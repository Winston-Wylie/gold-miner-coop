import Peer, { type DataConnection } from 'peerjs';
import { MAX_LEVELS } from '../../shared/constants.js';
import {
  buyShopItem,
  createInitialGameState,
  launchHook,
  setShopReady,
  spinCasino,
  stepGame,
  useDynamite,
} from '../../shared/engine.js';
import type {
  ClientMessage,
  GameState,
  LobbySnapshot,
  PlayerSlot,
  ServerMessage,
} from '../../shared/types.js';
import type { SavedSession } from './net.js';

const P2P_PREFIX = 'gmc-p2p-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_STORAGE_KEY = 'gold_miner_coop_p2p_session';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.miwifi.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

interface HostSeat {
  slot: PlayerSlot;
  name: string;
  token: string;
  ready: boolean;
  connected: boolean;
}

function randomCode(len = 4): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

function randomToken(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeName(raw: string, fallback: string): string {
  const cleaned = raw.trim().slice(0, 14);
  return cleaned.length > 0 ? cleaned : fallback;
}

export class PeerNetClient {
  private peer: Peer | null = null;
  private role: 'NONE' | 'HOST' | 'GUEST' = 'NONE';
  private guestConn: DataConnection | null = null;
  private guestTimeout: number | null = null;
  private connectInFlight = false;

  // Host state
  private roomCode = '';
  private roomStatus: 'LOBBY' | 'INGAME' = 'LOBBY';
  private startLevel = 1;
  private seats: [HostSeat | null, HostSeat | null] = [null, null];
  private guestPeerConn: DataConnection | null = null;
  private game: GameState | null = null;
  private tickTimer: number | null = null;
  private broadcastCounter = 0;

  private onMessage: (msg: ServerMessage) => void;
  private onConnectionChange: (connected: boolean) => void;

  constructor(
    onMessage: (msg: ServerMessage) => void,
    onConnectionChange: (connected: boolean) => void
  ) {
    this.onMessage = onMessage;
    this.onConnectionChange = onConnectionChange;
  }

  getSavedSession(): SavedSession | null {
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SavedSession;
      if (parsed.code && parsed.token) return parsed;
    } catch {
      // Ignore storage errors
    }
    return null;
  }

  saveSession(code: string, token: string): void {
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ code, token }));
    } catch {
      // Ignore storage errors
    }
  }

  clearSession(): void {
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  connect(onOpen?: () => void): void {
    if (onOpen) onOpen();
  }

  send(msg: ClientMessage): void {
    switch (msg.type) {
      case 'CREATE_ROOM':
        this.createHostRoom(msg.playerName);
        return;
      case 'JOIN_ROOM':
        this.joinHostRoom(msg.code, msg.playerName);
        return;
      case 'RECONNECT':
        // In P2P mode, guest reconnects by dialing the host Peer ID with its saved token
        this.reconnectGuestRoom(msg.code, msg.token);
        return;
      case 'PING':
        return;
      default:
        break;
    }

    if (this.role === 'HOST') {
      this.handleHostAction(0, msg);
    } else if (this.role === 'GUEST' && this.guestConn && this.guestConn.open) {
      this.guestConn.send(msg);
    }
  }

  leaveRoom(): void {
    if (this.role === 'GUEST' && this.guestConn && this.guestConn.open) {
      try {
        this.guestConn.send({ type: 'LEAVE_ROOM' } satisfies ClientMessage);
      } catch {
        // Ignore send errors on leave
      }
    }
    this.disconnect();
  }

  disconnect(): void {
    this.clearSession();
    this.cleanupPeer();
  }

  private cleanupPeer(): void {
    this.connectInFlight = false;
    if (this.guestTimeout !== null) {
      clearTimeout(this.guestTimeout);
      this.guestTimeout = null;
    }
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.guestConn) {
      this.guestConn.close();
      this.guestConn = null;
    }
    if (this.guestPeerConn) {
      this.guestPeerConn.close();
      this.guestPeerConn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    this.role = 'NONE';
    this.roomCode = '';
    this.roomStatus = 'LOBBY';
    this.startLevel = 1;
    this.seats = [null, null];
    this.game = null;
  }

  private createHostRoom(rawName: string, attempt = 0): void {
    this.cleanupPeer();
    this.role = 'HOST';
    const code = randomCode(4);
    const name = sanitizeName(rawName, '矿工阿金');
    const token = randomToken();

    const peer = new Peer(`${P2P_PREFIX}${code}`, {
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.roomCode = code;
      this.roomStatus = 'LOBBY';
      this.seats = [
        { slot: 0, name, token, ready: false, connected: true },
        null,
      ];
      this.onConnectionChange(true);
      this.onMessage({ type: 'ROOM_JOINED', code, slot: 0, token });
      this.broadcastHostLobby();
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) {
        conn.close();
        return;
      }
      this.bindIncomingGuestConn(conn);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const type = (err as { type?: string }).type;
      if (type === 'unavailable-id' && attempt < 3) {
        this.createHostRoom(rawName, attempt + 1);
        return;
      }
      this.onMessage({
        type: 'ERROR',
        code: 'P2P_HOST_ERROR',
        message: 'P2P 信令连接失败，请检查网络后重试',
      });
    });
  }

  private bindIncomingGuestConn(conn: DataConnection): void {
    conn.on('data', (raw) => {
      const msg = raw as ClientMessage;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      if (msg.type === 'JOIN_ROOM') {
        if (this.roomStatus !== 'LOBBY') {
          this.sendToConn(conn, {
            type: 'ERROR',
            code: 'GAME_IN_PROGRESS',
            message: '该房间已经开局',
          });
          return;
        }
        if (this.seats[1] !== null && this.seats[1].connected) {
          this.sendToConn(conn, {
            type: 'ERROR',
            code: 'ROOM_FULL',
            message: '房间人数已满（最多 2 人）',
          });
          return;
        }
        if (this.guestPeerConn && this.guestPeerConn !== conn) {
          this.guestPeerConn.close();
        }
        this.guestPeerConn = conn;
        const token = randomToken();
        const name = sanitizeName(msg.playerName, '矿工搭档');
        this.seats[1] = {
          slot: 1,
          name,
          token,
          ready: false,
          connected: true,
        };
        this.sendToConn(conn, {
          type: 'ROOM_JOINED',
          code: this.roomCode,
          slot: 1,
          token,
        });
        this.broadcastHostLobby();
        return;
      }

      if (msg.type === 'RECONNECT') {
        const seat = this.seats[1];
        if (!seat || seat.token !== msg.token) {
          this.sendToConn(conn, {
            type: 'ERROR',
            code: 'INVALID_TOKEN',
            message: '重连凭证无效或房间已关闭',
          });
          return;
        }
        if (this.guestPeerConn && this.guestPeerConn !== conn) {
          this.guestPeerConn.close();
        }
        this.guestPeerConn = conn;
        seat.connected = true;
        this.sendToConn(conn, {
          type: 'ROOM_JOINED',
          code: this.roomCode,
          slot: 1,
          token: seat.token,
        });
        if (this.roomStatus === 'LOBBY') {
          this.broadcastHostLobby();
        } else if (this.game) {
          this.game.players[1].connected = true;
          this.game.paused = false;
          this.game.pauseReason = null;
          this.broadcastHostGame();
        }
        return;
      }

      if (this.guestPeerConn === conn) {
        this.handleHostAction(1, msg);
      }
    });

    conn.on('close', () => {
      if (this.guestPeerConn !== conn) return;
      this.guestPeerConn = null;
      const seat = this.seats[1];
      if (!seat) return;
      seat.connected = false;

      if (this.roomStatus === 'LOBBY') {
        this.seats[1] = null;
        this.broadcastHostLobby();
      } else if (this.game) {
        this.game.players[1].connected = false;
        this.game.paused = true;
        this.game.pauseReason = `${seat.name} 已断线，等待重连...`;
        this.broadcastHostGame();
      }
    });
  }

  private handleHostAction(slot: PlayerSlot, msg: ClientMessage): void {
    const seat = this.seats[slot];
    if (!seat) return;

    switch (msg.type) {
      case 'LEAVE_ROOM': {
        if (slot === 1) {
          this.seats[1] = null;
          if (this.guestPeerConn) {
            this.guestPeerConn.close();
            this.guestPeerConn = null;
          }
          if (this.roomStatus === 'LOBBY') {
            this.broadcastHostLobby();
          } else if (this.game) {
            this.game.players[1].connected = false;
            this.game.paused = true;
            this.game.pauseReason = `${seat.name} 已离开房间`;
            this.broadcastHostGame();
          }
        }
        return;
      }

      case 'SET_READY': {
        if (this.roomStatus !== 'LOBBY') return;
        seat.ready = Boolean(msg.ready);
        if (
          slot === 0 &&
          typeof msg.startLevel === 'number' &&
          msg.startLevel >= 1 &&
          msg.startLevel <= MAX_LEVELS
        ) {
          this.startLevel = Math.floor(msg.startLevel);
        }
        this.broadcastHostLobby();
        if (
          this.seats[0]?.connected &&
          this.seats[1]?.connected &&
          this.seats[0]?.ready &&
          this.seats[1]?.ready
        ) {
          this.startHostGame();
        }
        return;
      }

      case 'START_GAME': {
        if (this.roomStatus !== 'LOBBY') return;
        if (
          !this.seats[0]?.connected ||
          !this.seats[1]?.connected ||
          !this.seats[0]?.ready ||
          !this.seats[1]?.ready
        ) {
          this.emitToSlot(slot, {
            type: 'ERROR',
            code: 'NOT_READY',
            message: '请等待两名玩家都已加入并点击准备',
          });
          return;
        }
        this.startHostGame();
        return;
      }

      case 'INPUT_LAUNCH': {
        if (this.roomStatus !== 'INGAME' || !this.game) return;
        if (launchHook(this.game, slot)) {
          this.broadcastHostGame();
        }
        return;
      }

      case 'INPUT_DYNAMITE': {
        if (this.roomStatus !== 'INGAME' || !this.game) return;
        if (useDynamite(this.game, slot)) {
          this.broadcastHostGame();
        }
        return;
      }

      case 'SHOP_BUY': {
        if (this.roomStatus !== 'INGAME' || !this.game) return;
        const res = buyShopItem(this.game, slot, msg.itemId);
        if (!res.ok && res.reason) {
          this.emitToSlot(slot, {
            type: 'ERROR',
            code: 'SHOP_BUY_FAILED',
            message: res.reason,
          });
          return;
        }
        this.broadcastHostGame();
        return;
      }

      case 'CASINO_SPIN': {
        if (this.roomStatus !== 'INGAME' || !this.game) return;
        const res = spinCasino(this.game, slot, msg.stake);
        if (!res.ok && res.reason) {
          this.emitToSlot(slot, {
            type: 'ERROR',
            code: 'CASINO_SPIN_FAILED',
            message: res.reason,
          });
          return;
        }
        this.broadcastHostGame();
        return;
      }

      case 'SHOP_READY': {
        if (this.roomStatus !== 'INGAME' || !this.game) return;
        setShopReady(this.game, slot);
        this.broadcastHostGame();
        return;
      }

      case 'RESTART_GAME': {
        if (this.roomStatus !== 'INGAME' || !this.game) return;
        if (this.game.phase !== 'GAME_OVER' && this.game.phase !== 'VICTORY') return;
        if (!this.seats[0]?.connected || !this.seats[1]?.connected) {
          this.emitToSlot(slot, {
            type: 'ERROR',
            code: 'PLAYER_MISSING',
            message: '需要两位玩家都在线才能重新开局',
          });
          return;
        }
        this.startHostGame();
        return;
      }
    }
  }

  private startHostGame(): void {
    const p1 = this.seats[0];
    const p2 = this.seats[1];
    if (!p1 || !p2) return;

    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }

    this.roomStatus = 'INGAME';
    this.game = createInitialGameState(p1.name, p2.name, this.startLevel);
    this.broadcastCounter = 0;
    this.broadcastHostGame();

    this.tickTimer = window.setInterval(() => {
      if (!this.game) return;
      const prevPhase = this.game.phase;
      const prevEvents = this.game.nextEventId;

      stepGame(this.game, 1 / 60);

      this.broadcastCounter += 1;
      const phaseChanged = this.game.phase !== prevPhase;
      const eventTriggered = this.game.nextEventId !== prevEvents;

      if (phaseChanged || eventTriggered || this.broadcastCounter >= 2) {
        this.broadcastCounter = 0;
        this.broadcastHostGame();
      }
    }, Math.round(1000 / 60));
  }

  private buildLobbySnapshot(): LobbySnapshot {
    const seats = ([0, 1] as PlayerSlot[]).map((slot) => {
      const seat = this.seats[slot];
      if (!seat) {
        return {
          slot,
          occupied: false,
          name: '',
          ready: false,
          connected: false,
        };
      }
      return {
        slot,
        occupied: true,
        name: seat.name,
        ready: seat.ready,
        connected: seat.connected,
      };
    }) as [LobbySnapshot['seats'][0], LobbySnapshot['seats'][1]];

    const canStart = Boolean(
      this.seats[0]?.connected &&
        this.seats[1]?.connected &&
        this.seats[0]?.ready &&
        this.seats[1]?.ready
    );

    return {
      code: this.roomCode,
      startLevel: this.startLevel,
      seats,
      canStart,
    };
  }

  private broadcastHostLobby(): void {
    const msg: ServerMessage = { type: 'LOBBY_UPDATE', lobby: this.buildLobbySnapshot() };
    this.onMessage(msg);
    if (this.guestPeerConn && this.guestPeerConn.open) {
      this.guestPeerConn.send(msg);
    }
  }

  private broadcastHostGame(): void {
    if (!this.game) return;
    // Clone snapshot for host UI so client rendering doesn't mutate server references unexpectedly
    const snapshot = JSON.parse(JSON.stringify(this.game)) as GameState;
    this.onMessage({ type: 'GAME_STATE', state: snapshot });
    if (this.guestPeerConn && this.guestPeerConn.open) {
      this.guestPeerConn.send({ type: 'GAME_STATE', state: snapshot } satisfies ServerMessage);
    }
  }

  private emitToSlot(slot: PlayerSlot, msg: ServerMessage): void {
    if (slot === 0) {
      this.onMessage(msg);
    } else if (this.guestPeerConn && this.guestPeerConn.open) {
      this.guestPeerConn.send(msg);
    }
  }

  private sendToConn(conn: DataConnection, msg: ServerMessage): void {
    if (conn.open) {
      conn.send(msg);
    }
  }

  private joinHostRoom(rawCode: string, playerName: string): void {
    const code = rawCode.replace(/\s+/g, '').toUpperCase();
    this.dialHost(code, { type: 'JOIN_ROOM', code, playerName });
  }

  private reconnectGuestRoom(rawCode: string, token: string): void {
    const code = rawCode.replace(/\s+/g, '').toUpperCase();
    this.dialHost(code, { type: 'RECONNECT', code, token });
  }

  private dialHost(code: string, handshakeMsg: ClientMessage): void {
    if (this.connectInFlight) return;
    this.cleanupPeer();
    this.role = 'GUEST';
    this.connectInFlight = true;

    const peer = new Peer({ config: { iceServers: ICE_SERVERS } });
    this.peer = peer;

    this.guestTimeout = window.setTimeout(() => {
      if (!this.connectInFlight) return;
      this.cleanupPeer();
      this.onMessage({
        type: 'ERROR',
        code: 'ROOM_NOT_FOUND',
        message: `连接房间 ${code} 超时，请确认房间号正确且房主页面未关闭`,
      });
    }, 12_000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(`${P2P_PREFIX}${code}`, { reliable: true });
      this.guestConn = conn;

      conn.on('open', () => {
        if (this.guestConn !== conn) return;
        this.connectInFlight = false;
        if (this.guestTimeout !== null) {
          clearTimeout(this.guestTimeout);
          this.guestTimeout = null;
        }
        this.onConnectionChange(true);
        conn.send(handshakeMsg);
      });

      conn.on('data', (raw) => {
        const msg = raw as ServerMessage;
        if (msg && typeof msg === 'object' && typeof msg.type === 'string') {
          this.onMessage(msg);
        }
      });

      conn.on('close', () => {
        if (this.guestConn !== conn) return;
        this.onConnectionChange(false);
        this.guestConn = null;
      });

      conn.on('error', () => {
        if (!this.connectInFlight) return;
        this.cleanupPeer();
        this.onMessage({
          type: 'ERROR',
          code: 'P2P_CONNECT_FAILED',
          message: `无法建立 P2P 连接（房间 ${code} 可能已关闭或网络限制较严）`,
        });
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const type = (err as { type?: string }).type;
      this.cleanupPeer();
      this.onMessage({
        type: 'ERROR',
        code: type === 'peer-unavailable' ? 'ROOM_NOT_FOUND' : 'P2P_ERROR',
        message:
          type === 'peer-unavailable'
            ? `未找到房间 ${code}，请确认房主仍停留在页面中`
            : 'P2P 连接异常，请稍后重试',
      });
    });
  }
}
