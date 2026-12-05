import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import { MAX_LEVELS } from '../shared/constants.js';
import {
  buyShopItem,
  createInitialGameState,
  launchHook,
  setShopReady,
  spinCasino,
  stepGame,
  useDynamite,
} from '../shared/engine.js';
import type {
  ClientMessage,
  GameState,
  LobbySnapshot,
  PlayerSlot,
  ServerMessage,
} from '../shared/types.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TICK_RATE_HZ = 60;
const TICK_DT = 1 / TICK_RATE_HZ;
const BROADCAST_EVERY_TICKS = 2; // 30Hz snapshots
const RECONNECT_GRACE_MS = 30_000;
const LOBBY_RECONNECT_GRACE_MS = 180_000;

interface Seat {
  slot: PlayerSlot;
  name: string;
  token: string;
  ws: WebSocket | null;
  ready: boolean;
  connected: boolean;
  disconnectTimer: NodeJS.Timeout | null;
}

interface Room {
  code: string;
  status: 'LOBBY' | 'INGAME';
  startLevel: number;
  slots: [Seat | null, Seat | null];
  game: GameState | null;
  tickInterval: NodeJS.Timeout | null;
  broadcastCounter: number;
}

interface SocketBinding {
  code: string;
  slot: PlayerSlot;
}

function sanitizeName(raw: string, fallback: string): string {
  const cleaned = raw.trim().slice(0, 14);
  return cleaned.length > 0 ? cleaned : fallback;
}

function generateToken(): string {
  return randomBytes(12).toString('hex');
}

export class RoomManager {
  private rooms = new Map<string, Room>();
  private bindings = new Map<WebSocket, SocketBinding>();

  getRoomCount(): number {
    return this.rooms.size;
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        const idx = randomBytes(1)[0] % ROOM_CODE_ALPHABET.length;
        code += ROOM_CODE_ALPHABET[idx];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    return `${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  private send(ws: WebSocket | null, msg: ServerMessage): void {
    if (!ws || ws.readyState !== 1) return; // 1 = WebSocket.OPEN
    ws.send(JSON.stringify(msg));
  }

  private sendError(ws: WebSocket, code: string, message: string): void {
    this.send(ws, { type: 'ERROR', code, message });
  }

  private buildLobbySnapshot(room: Room): LobbySnapshot {
    const seats = ([0, 1] as PlayerSlot[]).map((slot) => {
      const seat = room.slots[slot];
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
      room.slots[0]?.connected &&
        room.slots[1]?.connected &&
        room.slots[0]?.ready &&
        room.slots[1]?.ready
    );

    return {
      code: room.code,
      startLevel: room.startLevel,
      seats,
      canStart,
    };
  }

  private broadcastLobby(room: Room): void {
    const lobby = this.buildLobbySnapshot(room);
    for (const seat of room.slots) {
      if (seat?.ws) {
        this.send(seat.ws, { type: 'LOBBY_UPDATE', lobby });
      }
    }
  }

  private broadcastGameState(room: Room): void {
    if (!room.game) return;
    const payload: ServerMessage = { type: 'GAME_STATE', state: room.game };
    const serialized = JSON.stringify(payload);
    for (const seat of room.slots) {
      if (seat?.ws && seat.ws.readyState === 1) {
        seat.ws.send(serialized);
      }
    }
  }

  private detachSocket(ws: WebSocket): void {
    const prev = this.bindings.get(ws);
    if (!prev) return;
    this.bindings.delete(ws);
    const room = this.rooms.get(prev.code);
    if (!room) return;
    const seat = room.slots[prev.slot];
    if (seat && seat.ws === ws) {
      this.handleSeatDisconnect(room, seat);
    }
  }

  private destroyRoom(room: Room): void {
    if (room.tickInterval) {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
    }
    for (const seat of room.slots) {
      if (seat?.disconnectTimer) {
        clearTimeout(seat.disconnectTimer);
        seat.disconnectTimer = null;
      }
      if (seat?.ws) {
        this.bindings.delete(seat.ws);
      }
    }
    this.rooms.delete(room.code);
  }

  private startRoomGame(room: Room): void {
    const p1 = room.slots[0];
    const p2 = room.slots[1];
    if (!p1 || !p2) return;

    if (room.tickInterval) {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
    }

    room.status = 'INGAME';
    room.game = createInitialGameState(p1.name, p2.name, room.startLevel);
    room.broadcastCounter = 0;

    this.broadcastGameState(room);

    room.tickInterval = setInterval(() => {
      if (!room.game) return;
      const prevPhase = room.game.phase;
      const prevEventsCount = room.game.nextEventId;

      stepGame(room.game, TICK_DT);

      room.broadcastCounter += 1;
      const phaseChanged = room.game.phase !== prevPhase;
      const eventTriggered = room.game.nextEventId !== prevEventsCount;

      if (phaseChanged || eventTriggered || room.broadcastCounter >= BROADCAST_EVERY_TICKS) {
        room.broadcastCounter = 0;
        this.broadcastGameState(room);
      }
    }, Math.round(1000 / TICK_RATE_HZ));
  }

  handleMessage(ws: WebSocket, rawData: string): void {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawData) as ClientMessage;
    } catch {
      this.sendError(ws, 'BAD_JSON', '无效的指令格式');
      return;
    }

    switch (msg.type) {
      case 'PING':
        this.send(ws, { type: 'PONG', ts: msg.ts });
        return;

      case 'CREATE_ROOM': {
        this.detachSocket(ws);
        const code = this.generateRoomCode();
        const token = generateToken();
        const name = sanitizeName(msg.playerName, '矿工 1 号');
        const seat: Seat = {
          slot: 0,
          name,
          token,
          ws,
          ready: false,
          connected: true,
          disconnectTimer: null,
        };
        const room: Room = {
          code,
          status: 'LOBBY',
          startLevel: 1,
          slots: [seat, null],
          game: null,
          tickInterval: null,
          broadcastCounter: 0,
        };
        this.rooms.set(code, room);
        this.bindings.set(ws, { code, slot: 0 });
        console.log(`[room] created ${code} by ${name}`);
        this.send(ws, { type: 'ROOM_JOINED', code, slot: 0, token });
        this.broadcastLobby(room);
        return;
      }

      case 'JOIN_ROOM': {
        const normalizedCode = msg.code.replace(/\s+/g, '').toUpperCase();
        const room = this.rooms.get(normalizedCode);
        if (!room) {
          console.log(`[room] join failed: ${normalizedCode || '(empty)'} not found`);
          this.sendError(ws, 'ROOM_NOT_FOUND', `未找到房间 ${normalizedCode || ''}`);
          return;
        }
        if (room.status !== 'LOBBY') {
          this.sendError(ws, 'GAME_IN_PROGRESS', '该房间已经开局');
          return;
        }
        const freeSlot: PlayerSlot | null =
          room.slots[0] === null ? 0 : room.slots[1] === null ? 1 : null;
        if (freeSlot === null) {
          this.sendError(ws, 'ROOM_FULL', '房间人数已满（最多 2 人）');
          return;
        }

        this.detachSocket(ws);
        const token = generateToken();
        const fallbackName = freeSlot === 0 ? '矿工 1 号' : '矿工 2 号';
        const name = sanitizeName(msg.playerName, fallbackName);
        room.slots[freeSlot] = {
          slot: freeSlot,
          name,
          token,
          ws,
          ready: false,
          connected: true,
          disconnectTimer: null,
        };
        this.bindings.set(ws, { code: room.code, slot: freeSlot });
        console.log(`[room] ${name} joined ${room.code} at slot ${freeSlot}`);
        this.send(ws, { type: 'ROOM_JOINED', code: room.code, slot: freeSlot, token });
        this.broadcastLobby(room);
        return;
      }

      case 'RECONNECT': {
        const normalizedCode = msg.code.replace(/\s+/g, '').toUpperCase();
        const room = this.rooms.get(normalizedCode);
        if (!room) {
          this.sendError(ws, 'ROOM_NOT_FOUND', '房间已关闭或不存在');
          return;
        }
        const seat = room.slots.find((s) => s && s.token === msg.token);
        if (!seat) {
          this.sendError(ws, 'INVALID_TOKEN', '重连凭证无效或已过期');
          return;
        }

        if (seat.disconnectTimer) {
          clearTimeout(seat.disconnectTimer);
          seat.disconnectTimer = null;
        }
        if (seat.ws && seat.ws !== ws) {
          this.bindings.delete(seat.ws);
          seat.ws.close();
        }
        seat.ws = ws;
        seat.connected = true;
        this.bindings.set(ws, { code: room.code, slot: seat.slot });
        console.log(`[room] ${seat.name} reconnected to ${room.code} slot ${seat.slot}`);

        this.send(ws, {
          type: 'ROOM_JOINED',
          code: room.code,
          slot: seat.slot,
          token: seat.token,
        });

        if (room.status === 'LOBBY') {
          this.broadcastLobby(room);
        } else if (room.game) {
          room.game.players[seat.slot].connected = true;
          const allConnected = Boolean(
            room.slots[0]?.connected && room.slots[1]?.connected
          );
          if (allConnected) {
            room.game.paused = false;
            room.game.pauseReason = null;
          }
          this.broadcastGameState(room);
        }
        return;
      }

      default:
        break;
    }

    const binding = this.bindings.get(ws);
    if (!binding) {
      this.sendError(ws, 'NOT_IN_ROOM', '尚未加入任何房间');
      return;
    }
    const room = this.rooms.get(binding.code);
    if (!room) {
      this.sendError(ws, 'ROOM_NOT_FOUND', '房间已不存在');
      return;
    }
    const seat = room.slots[binding.slot];
    if (!seat) return;

    switch (msg.type) {
      case 'SET_READY': {
        if (room.status !== 'LOBBY') return;
        seat.ready = Boolean(msg.ready);
        if (
          binding.slot === 0 &&
          typeof msg.startLevel === 'number' &&
          msg.startLevel >= 1 &&
          msg.startLevel <= MAX_LEVELS
        ) {
          room.startLevel = Math.floor(msg.startLevel);
        }
        this.broadcastLobby(room);
        if (
          room.slots[0]?.connected &&
          room.slots[1]?.connected &&
          room.slots[0]?.ready &&
          room.slots[1]?.ready
        ) {
          this.startRoomGame(room);
        }
        return;
      }

      case 'START_GAME': {
        if (room.status !== 'LOBBY') return;
        if (
          binding.slot === 0 &&
          typeof msg.startLevel === 'number' &&
          msg.startLevel >= 1 &&
          msg.startLevel <= MAX_LEVELS
        ) {
          room.startLevel = Math.floor(msg.startLevel);
        }
        if (
          !room.slots[0]?.connected ||
          !room.slots[1]?.connected ||
          !room.slots[0]?.ready ||
          !room.slots[1]?.ready
        ) {
          this.sendError(ws, 'NOT_READY', '请等待两名玩家都已加入并点击准备');
          return;
        }
        this.startRoomGame(room);
        return;
      }

      case 'INPUT_LAUNCH': {
        if (room.status !== 'INGAME' || !room.game) return;
        if (launchHook(room.game, binding.slot)) {
          this.broadcastGameState(room);
        }
        return;
      }

      case 'INPUT_DYNAMITE': {
        if (room.status !== 'INGAME' || !room.game) return;
        if (useDynamite(room.game, binding.slot)) {
          this.broadcastGameState(room);
        }
        return;
      }

      case 'SHOP_BUY': {
        if (room.status !== 'INGAME' || !room.game) return;
        const result = buyShopItem(room.game, binding.slot, msg.itemId);
        if (!result.ok && result.reason) {
          this.sendError(ws, 'SHOP_BUY_FAILED', result.reason);
          return;
        }
        this.broadcastGameState(room);
        return;
      }

      case 'CASINO_SPIN': {
        if (room.status !== 'INGAME' || !room.game) return;
        const result = spinCasino(room.game, binding.slot, msg.stake);
        if (!result.ok && result.reason) {
          this.sendError(ws, 'CASINO_SPIN_FAILED', result.reason);
          return;
        }
        this.broadcastGameState(room);
        return;
      }

      case 'SHOP_READY': {
        if (room.status !== 'INGAME' || !room.game) return;
        setShopReady(room.game, binding.slot);
        this.broadcastGameState(room);
        return;
      }

      case 'RESTART_GAME': {
        if (room.status !== 'INGAME' || !room.game) return;
        if (room.game.phase !== 'GAME_OVER' && room.game.phase !== 'VICTORY') return;
        if (!room.slots[0]?.connected || !room.slots[1]?.connected) {
          this.sendError(ws, 'PLAYER_MISSING', '需要两位玩家都在线才能重新开局');
          return;
        }
        this.startRoomGame(room);
        return;
      }

      case 'LEAVE_ROOM': {
        this.bindings.delete(ws);
        if (seat.disconnectTimer) {
          clearTimeout(seat.disconnectTimer);
          seat.disconnectTimer = null;
        }
        seat.ws = null;
        seat.connected = false;
        console.log(`[room] ${seat.name} explicitly left ${room.code}`);

        if (room.status === 'LOBBY') {
          room.slots[seat.slot] = null;
          if (!room.slots[0] && !room.slots[1]) {
            console.log(`[room] destroyed empty lobby ${room.code}`);
            this.destroyRoom(room);
          } else {
            this.broadcastLobby(room);
          }
        } else {
          this.handleSeatDisconnect(room, seat);
        }
        return;
      }
    }
  }

  handleDisconnect(ws: WebSocket): void {
    const binding = this.bindings.get(ws);
    if (!binding) return;
    this.bindings.delete(ws);

    const room = this.rooms.get(binding.code);
    if (!room) return;
    const seat = room.slots[binding.slot];
    if (!seat || seat.ws !== ws) return;

    this.handleSeatDisconnect(room, seat);
  }

  private handleSeatDisconnect(room: Room, seat: Seat): void {
    seat.ws = null;
    seat.connected = false;

    if (room.status === 'LOBBY') {
      console.log(`[room] ${seat.name} disconnected in lobby ${room.code}; keeping seat for 180s`);
      this.broadcastLobby(room);
      if (seat.disconnectTimer) {
        clearTimeout(seat.disconnectTimer);
      }
      seat.disconnectTimer = setTimeout(() => {
        seat.disconnectTimer = null;
        if (seat.connected) return;
        room.slots[seat.slot] = null;
        if (!room.slots[0] && !room.slots[1]) {
          console.log(`[room] destroyed expired lobby ${room.code}`);
          this.destroyRoom(room);
        } else {
          this.broadcastLobby(room);
        }
      }, LOBBY_RECONNECT_GRACE_MS);
      return;
    }

    if (room.game) {
      room.game.players[seat.slot].connected = false;
      room.game.paused = true;
      room.game.pauseReason = `${seat.name} 已断线，等待 30 秒内重连...`;
      this.broadcastGameState(room);
    }

    if (seat.disconnectTimer) {
      clearTimeout(seat.disconnectTimer);
    }

    seat.disconnectTimer = setTimeout(() => {
      seat.disconnectTimer = null;
      const otherSlot: PlayerSlot = seat.slot === 0 ? 1 : 0;
      const otherSeat = room.slots[otherSlot];

      if (!otherSeat || !otherSeat.connected) {
        this.destroyRoom(room);
        return;
      }

      if (room.game) {
        room.game.pauseReason = `${seat.name} 重连超时，本局已结束，可返回大厅重新组队`;
        this.broadcastGameState(room);
      }
      this.sendError(otherSeat.ws!, 'PARTNER_TIMEOUT', `${seat.name} 超过 30 秒未重连，房间即将关闭`);
      this.destroyRoom(room);
    }, RECONNECT_GRACE_MS);
  }

  dispose(): void {
    for (const room of [...this.rooms.values()]) {
      this.destroyRoom(room);
    }
    this.bindings.clear();
  }
}
