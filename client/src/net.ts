import type { ClientMessage, ServerMessage } from '../../shared/types.js';

export interface SavedSession {
  code: string;
  token: string;
}

const SESSION_STORAGE_KEY = 'gold_miner_coop_session';

export class NetClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private intentionalClose = false;
  private onMessage: (msg: ServerMessage) => void;
  private onConnectionChange: (connected: boolean) => void;

  constructor(
    onMessage: (msg: ServerMessage) => void,
    onConnectionChange: (connected: boolean) => void
  ) {
    this.onMessage = onMessage;
    this.onConnectionChange = onConnectionChange;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.ensureSessionConnected();
        }
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.ensureSessionConnected();
      });
    }
  }

  private ensureSessionConnected(): void {
    if (this.intentionalClose) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const saved = this.getSavedSession();
    if (!saved) return;
    this.connect(() => {
      this.send({ type: 'RECONNECT', code: saved.code, token: saved.token });
    });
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
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this.ws.readyState === WebSocket.OPEN && onOpen) {
        onOpen();
      }
      return;
    }

    this.intentionalClose = false;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${location.host}/ws`;
    const socket = new WebSocket(wsUrl);
    this.ws = socket;

    socket.addEventListener('open', () => {
      this.onConnectionChange(true);
      this.startPing();
      if (onOpen) onOpen();
    });

    socket.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerMessage;
        this.onMessage(msg);
      } catch {
        // Ignore malformed messages
      }
    });

    socket.addEventListener('close', () => {
      this.stopPing();
      this.onConnectionChange(false);
      this.ws = null;

      if (!this.intentionalClose) {
        const saved = this.getSavedSession();
        if (saved) {
          this.scheduleReconnect(saved);
        }
      }
    });
  }

  private scheduleReconnect(saved: SavedSession): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect(() => {
        this.send({ type: 'RECONNECT', code: saved.code, token: saved.token });
      });
    }, 1200);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'PING', ts: Date.now() });
    }, 15_000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      this.connect(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify(msg));
        }
      });
    }
  }

  leaveRoom(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'LEAVE_ROOM' }));
    }
    this.disconnect();
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.clearSession();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopPing();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
