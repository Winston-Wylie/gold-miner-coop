import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createAppServer, type AppServerInstance } from '../server/index.js';
import type { ClientMessage, ServerMessage } from '../shared/types.js';

class TestWsClient {
  ws: WebSocket;
  private queue: ServerMessage[] = [];
  private waiters: Array<(msg: ServerMessage) => void> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as ServerMessage;
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter(parsed);
      } else {
        this.queue.push(parsed);
      }
    });
  }

  async waitOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', (err) => reject(err));
    });
  }

  send(msg: ClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  async nextMessage(timeoutMs = 3000): Promise<ServerMessage> {
    if (this.queue.length > 0) {
      return this.queue.shift()!;
    }
    return await new Promise<ServerMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(onMsg);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for WS message after ${timeoutMs}ms`));
      }, timeoutMs);

      const onMsg = (msg: ServerMessage) => {
        clearTimeout(timer);
        resolve(msg);
      };
      this.waiters.push(onMsg);
    });
  }

  async waitFor<T extends ServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
    timeoutMs = 3500
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const remaining = Math.max(100, deadline - Date.now());
      const msg = await this.nextMessage(remaining);
      if (msg.type === type) {
        const typed = msg as Extract<ServerMessage, { type: T }>;
        if (!predicate || predicate(typed)) {
          return typed;
        }
      }
    }
    throw new Error(`Timed out waiting for message type ${type}`);
  }

  close(): void {
    this.ws.close();
  }
}

describe('Multiplayer Room Server Integration', () => {
  let server: AppServerInstance | null = null;
  const openClients: TestWsClient[] = [];

  afterEach(async () => {
    for (const c of openClients) {
      c.close();
    }
    openClients.length = 0;
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('creates room, joins 2nd player, rejects 3rd player, runs synchronized game, and handles disconnect/reconnect', async () => {
    server = await createAppServer({ port: 0, host: '127.0.0.1' });
    const wsUrl = `ws://127.0.0.1:${server.port}/ws`;

    const c1 = new TestWsClient(wsUrl);
    const c2 = new TestWsClient(wsUrl);
    const c3 = new TestWsClient(wsUrl);
    openClients.push(c1, c2, c3);

    await Promise.all([c1.waitOpen(), c2.waitOpen(), c3.waitOpen()]);

    // 1. P1 creates room
    c1.send({ type: 'CREATE_ROOM', playerName: '阿金' });
    const joined1 = await c1.waitFor('ROOM_JOINED');
    expect(joined1.slot).toBe(0);
    expect(joined1.code).toHaveLength(4);

    // 2. P2 joins room
    c2.send({ type: 'JOIN_ROOM', code: joined1.code, playerName: '老银' });
    const joined2 = await c2.waitFor('ROOM_JOINED');
    expect(joined2.slot).toBe(1);
    expect(joined2.code).toBe(joined1.code);

    const lobbyForP1 = await c1.waitFor(
      'LOBBY_UPDATE',
      (m) => m.lobby.seats[0].occupied && m.lobby.seats[1].occupied
    );
    expect(lobbyForP1.lobby.seats[0].name).toBe('阿金');
    expect(lobbyForP1.lobby.seats[1].name).toBe('老银');

    // 3. 3rd player is rejected with ROOM_FULL
    c3.send({ type: 'JOIN_ROOM', code: joined1.code, playerName: '路人甲' });
    const err3 = await c3.waitFor('ERROR');
    expect(err3.code).toBe('ROOM_FULL');

    // 4. Both players ready (with startLevel 8 allowed) -> game starts immediately
    c1.send({ type: 'SET_READY', ready: true, startLevel: 8 });
    c2.send({ type: 'SET_READY', ready: true });

    const [gs1, gs2] = await Promise.all([
      c1.waitFor('GAME_STATE', (m) => m.state.phase === 'PLAYING'),
      c2.waitFor('GAME_STATE', (m) => m.state.phase === 'PLAYING'),
    ]);
    expect(gs1.state.level).toBe(8);
    expect(gs1.state.maxLevels).toBe(8);
    expect(gs2.state.targetScore).toBe(12800);

    // 4b. CASINO_SPIN during PLAYING is cleanly rejected with CASINO_SPIN_FAILED
    c1.send({ type: 'CASINO_SPIN', stake: 'SMALL' });
    const casinoErr = await c1.waitFor('ERROR', (m) => m.code === 'CASINO_SPIN_FAILED');
    expect(casinoErr.code).toBe('CASINO_SPIN_FAILED');

    // 5. Both launch hooks -> server transitions both hooks to EXTENDING
    c1.send({ type: 'INPUT_LAUNCH' });
    c2.send({ type: 'INPUT_LAUNCH' });

    const launched = await c1.waitFor(
      'GAME_STATE',
      (m) =>
        m.state.players[0].hook.status !== 'SWINGING' &&
        m.state.players[1].hook.status !== 'SWINGING'
    );
    expect(launched.state.players[0].hook.status).not.toBe('SWINGING');
    expect(launched.state.players[1].hook.status).not.toBe('SWINGING');

    // 6. P1 disconnects -> game pauses, then P1 reconnects -> game resumes
    c1.close();
    const pausedMsg = await c2.waitFor('GAME_STATE', (m) => m.state.paused === true);
    expect(pausedMsg.state.players[0].connected).toBe(false);

    const c1Re = new TestWsClient(wsUrl);
    openClients.push(c1Re);
    await c1Re.waitOpen();
    c1Re.send({ type: 'RECONNECT', code: joined1.code, token: joined1.token });

    const reJoined = await c1Re.waitFor('ROOM_JOINED');
    expect(reJoined.slot).toBe(0);

    const resumed = await c2.waitFor('GAME_STATE', (m) => m.state.paused === false);
    expect(resumed.state.players[0].connected).toBe(true);
  });

  it('keeps lobby room alive when host briefly disconnects so friend can still join and host can reconnect', async () => {
    server = await createAppServer({ port: 0, host: '127.0.0.1' });
    const wsUrl = `ws://127.0.0.1:${server.port}/ws`;

    const host = new TestWsClient(wsUrl);
    const friend = new TestWsClient(wsUrl);
    openClients.push(host, friend);
    await Promise.all([host.waitOpen(), friend.waitOpen()]);

    host.send({ type: 'CREATE_ROOM', playerName: '房主阿金' });
    const hostJoined = await host.waitFor('ROOM_JOINED');

    // Host switches app / drops WS briefly in lobby
    host.close();
    await new Promise((r) => setTimeout(r, 60));

    // Friend can STILL join the same room code without ROOM_NOT_FOUND
    friend.send({ type: 'JOIN_ROOM', code: hostJoined.code, playerName: '远方好友' });
    const friendJoined = await friend.waitFor('ROOM_JOINED');
    expect(friendJoined.slot).toBe(1);
    expect(friendJoined.code).toBe(hostJoined.code);

    // Host comes back with token and both ready up
    const hostRe = new TestWsClient(wsUrl);
    openClients.push(hostRe);
    await hostRe.waitOpen();
    hostRe.send({ type: 'RECONNECT', code: hostJoined.code, token: hostJoined.token });
    await hostRe.waitFor('ROOM_JOINED');

    hostRe.send({ type: 'SET_READY', ready: true });
    friend.send({ type: 'SET_READY', ready: true });
    const started = await friend.waitFor('GAME_STATE', (m) => m.state.phase === 'PLAYING');
    expect(started.state.timeLeft).toBeLessThanOrEqual(45);

    // Explicit LEAVE_ROOM destroys empty lobby cleanly
    const cLeave = new TestWsClient(wsUrl);
    openClients.push(cLeave);
    await cLeave.waitOpen();
    cLeave.send({ type: 'CREATE_ROOM', playerName: 'Solo' });
    const jLeave = await cLeave.waitFor('ROOM_JOINED');
    cLeave.send({ type: 'LEAVE_ROOM' });
    await new Promise((r) => setTimeout(r, 60));

    const cCheck = new TestWsClient(wsUrl);
    openClients.push(cCheck);
    await cCheck.waitOpen();
    cCheck.send({ type: 'JOIN_ROOM', code: jLeave.code, playerName: 'Late' });
    const notFound = await cCheck.waitFor('ERROR');
    expect(notFound.code).toBe('ROOM_NOT_FOUND');
  });
});
