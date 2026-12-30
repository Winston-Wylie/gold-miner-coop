import {
  CASINO_BIG_STAKE,
  CASINO_MAX_SPINS_PER_SHOP,
  CASINO_SMALL_STAKE,
  LEVEL_EVENT_META,
} from '../../shared/constants.js';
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
  CasinoStake,
  GameState,
  LobbySnapshot,
  PlayerSlot,
  ServerMessage,
  ShopItemId,
  VisualEvent,
} from '../../shared/types.js';
import { soundEngine } from './audio.js';
import { NetClient } from './net.js';
import { PeerNetClient } from './p2p.js';
import { MineRenderer } from './renderer.js';

type GameTransport = NetClient | PeerNetClient;

type AppMode = 'HOME' | 'LOBBY' | 'ONLINE_GAME' | 'LOCAL_GAME';

const SHOP_TIPS = [
  '双人同时钩中大金块或大石头，拉回速度会翻倍！',
  '误抓到大石头别慌，有炸药时按上键就能当场炸掉。',
  '下一关钻石多的话，买瓶优质钻石粉非常划算。',
  '幸运三叶草能让神秘袋更容易开出高额金币。',
];

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element #${id}`);
  return el;
}

class GoldMinerApp {
  private canvas = $('mine-canvas') as HTMLCanvasElement;
  private canvasFrame = this.canvas.parentElement as HTMLElement;
  private renderer = new MineRenderer(this.canvas);
  private net: GameTransport;
  private useWsMode: boolean;

  private mode: AppMode = 'HOME';
  private onlineSlot: PlayerSlot | null = null;
  private roomCode: string | null = null;
  private publicBaseUrl: string | null = null;
  private lobby: LobbySnapshot | null = null;
  private gameState: GameState | null = null;
  private lastEventId = 0;
  private lastCountdownBeep = -1;
  private lastShopSignature = '';
  private lastFrameTs = performance.now();

  // DOM refs
  private screenHome = $('screen-home');
  private screenLobby = $('screen-lobby');
  private screenShop = $('screen-shop');
  private screenPause = $('screen-pause');
  private screenGameover = $('screen-gameover');

  private hudCluster = $('hud-cluster');
  private hudScore = $('hud-score');
  private hudTarget = $('hud-target');
  private hudLevel = $('hud-level');
  private hudTime = $('hud-time');
  private hudDynamite = $('hud-dynamite');
  private hudBuffs = $('hud-buffs');

  private btnExitGame = $('btn-exit-game');
  private btnMute = $('btn-mute');
  private muteLabel = $('mute-label');

  private tabOnline = $('tab-online');
  private tabLocal = $('tab-local');
  private panelOnline = $('panel-online');
  private panelLocal = $('panel-local');

  private inputName = $('input-name') as HTMLInputElement;
  private inputRoomCode = $('input-room-code') as HTMLInputElement;
  private homeError = $('home-error');
  private lobbyError = $('lobby-error');

  private controlsBar = $('game-controls-bar');
  private onlineTouchControls = $('online-touch-controls');
  private localTouchControls = $('local-touch-controls');
  private btnTouchDynamite = $('btn-touch-dynamite') as HTMLButtonElement;
  private btnP1Dynamite = $('btn-p1-dynamite') as HTMLButtonElement;
  private btnP2Dynamite = $('btn-p2-dynamite') as HTMLButtonElement;

  constructor() {
    this.useWsMode =
      new URLSearchParams(window.location.search).get('mode') === 'ws';
    this.net = this.useWsMode
      ? new NetClient(
          (msg) => this.handleServerMessage(msg),
          (connected) => this.handleConnectionChange(connected)
        )
      : new PeerNetClient(
          (msg) => this.handleServerMessage(msg),
          (connected) => this.handleConnectionChange(connected)
        );

    this.bindEvents();
    this.prefillFromUrl();
    this.tryAutoReconnect();
    if (this.useWsMode) {
      void this.fetchPublicBaseUrl();
    }
    this.syncUiChrome();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  private async fetchPublicBaseUrl(): Promise<void> {
    try {
      const res = await fetch('/api/info');
      if (!res.ok) return;
      const data = (await res.json()) as { publicUrl?: string | null };
      if (data.publicUrl) {
        this.publicBaseUrl = data.publicUrl;
        if (this.mode === 'LOBBY') {
          this.renderLobby();
        }
      }
    } catch {
      // Ignore info lookup failure
    }
  }

  private buildInviteUrl(code: string): string {
    const isLocalHost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';
    if (this.useWsMode && isLocalHost && this.publicBaseUrl) {
      return `${this.publicBaseUrl}/?room=${code}`;
    }
    const base = `${window.location.origin}${window.location.pathname}`;
    const suffix = this.useWsMode ? `room=${code}&mode=ws` : `room=${code}`;
    return `${base}?${suffix}`;
  }

  private buildCleanUrl(room?: string): string {
    const params = new URLSearchParams();
    if (room) params.set('room', room);
    if (this.useWsMode) params.set('mode', 'ws');
    const qs = params.toString();
    return qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  }

  private prefillFromUrl(): void {
    const params = new URLSearchParams(window.location.search);
    const rawRoom = params.get('room');
    if (rawRoom) {
      const room = rawRoom.replace(/\s+/g, '').toUpperCase().slice(0, 4);
      this.inputRoomCode.value = room;
      this.switchHomeTab('online');
      const saved = this.net.getSavedSession();
      if (saved && saved.code !== room) {
        this.net.clearSession();
      }
    }
  }

  private tryAutoReconnect(): void {
    const saved = this.net.getSavedSession();
    if (!saved) return;
    this.net.connect(() => {
      this.net.send({ type: 'RECONNECT', code: saved.code, token: saved.token });
    });
  }

  private bindEvents(): void {
    this.tabOnline.addEventListener('click', () => this.switchHomeTab('online'));
    this.tabLocal.addEventListener('click', () => this.switchHomeTab('local'));

    this.btnMute.addEventListener('click', () => {
      const muted = soundEngine.toggleMute();
      this.muteLabel.textContent = muted ? '音效：关' : '音效：开';
    });

    $('btn-create-room').addEventListener('click', () => {
      soundEngine.unlock();
      this.showError(this.homeError, '');
      const name = this.inputName.value.trim() || '矿工阿金';
      this.net.send({ type: 'CREATE_ROOM', playerName: name });
    });

    $('form-join-room').addEventListener('submit', (e) => {
      e.preventDefault();
      soundEngine.unlock();
      this.showError(this.homeError, '');
      const code = this.inputRoomCode.value.replace(/\s+/g, '').toUpperCase();
      if (code.length !== 4) {
        this.showError(this.homeError, '请输入 4 位房间号');
        return;
      }
      const name = this.inputName.value.trim() || '矿工搭档';
      this.net.send({ type: 'JOIN_ROOM', code, playerName: name });
    });

    $('btn-start-local').addEventListener('click', () => {
      soundEngine.unlock();
      this.startLocalGame();
    });

    $('btn-copy-invite').addEventListener('click', async () => {
      if (!this.roomCode) return;
      const inviteUrl = this.buildInviteUrl(this.roomCode);
      try {
        await navigator.clipboard.writeText(inviteUrl);
        const btn = $('btn-copy-invite');
        btn.textContent = '已复制链接';
        window.setTimeout(() => {
          btn.textContent = '复制邀请链接';
        }, 1800);
      } catch {
        window.prompt('复制下面链接发给好友：', inviteUrl);
      }
    });

    ($('select-start-level') as HTMLSelectElement).addEventListener('change', (e) => {
      if (!this.lobby || this.onlineSlot !== 0) return;
      const level = Number((e.target as HTMLSelectElement).value) || 1;
      const myReady = this.lobby.seats[0].ready;
      this.net.send({ type: 'SET_READY', ready: myReady, startLevel: level });
    });

    $('btn-toggle-ready').addEventListener('click', () => {
      soundEngine.unlock();
      if (!this.lobby || this.onlineSlot === null) return;
      const currentlyReady = this.lobby.seats[this.onlineSlot].ready;
      const level = Number(($('select-start-level') as HTMLSelectElement).value) || 1;
      this.net.send({
        type: 'SET_READY',
        ready: !currentlyReady,
        startLevel: this.onlineSlot === 0 ? level : undefined,
      });
    });

    $('btn-leave-room').addEventListener('click', () => this.returnHome());
    this.btnExitGame.addEventListener('click', () => this.returnHome());
    $('btn-pause-home').addEventListener('click', () => this.returnHome());
    $('btn-over-home').addEventListener('click', () => this.returnHome());

    $('btn-shop-ready').addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'ONLINE_GAME') {
        this.net.send({ type: 'SHOP_READY' });
      } else if (this.mode === 'LOCAL_GAME' && this.gameState) {
        setShopReady(this.gameState, 0);
        setShopReady(this.gameState, 1);
        this.syncUiChrome();
      }
    });

    $('btn-restart').addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'ONLINE_GAME') {
        this.net.send({ type: 'RESTART_GAME' });
      } else if (this.mode === 'LOCAL_GAME') {
        this.startLocalGame();
      }
    });

    $('btn-casino-small').addEventListener('click', () => this.handleCasinoSpin('SMALL'));
    $('btn-casino-big').addEventListener('click', () => this.handleCasinoSpin('BIG'));

    // Canvas click/tap to launch hook in Online mode
    this.canvas.addEventListener('pointerdown', () => {
      soundEngine.unlock();
      if (this.mode === 'ONLINE_GAME' && this.gameState?.phase === 'PLAYING') {
        this.net.send({ type: 'INPUT_LAUNCH' });
      }
    });

    // Touch buttons
    $('btn-touch-launch').addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'ONLINE_GAME') {
        this.net.send({ type: 'INPUT_LAUNCH' });
      }
    });
    this.btnTouchDynamite.addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'ONLINE_GAME') {
        this.net.send({ type: 'INPUT_DYNAMITE' });
      }
    });

    $('btn-p1-launch').addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'LOCAL_GAME' && this.gameState) {
        launchHook(this.gameState, 0);
      }
    });
    this.btnP1Dynamite.addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'LOCAL_GAME' && this.gameState) {
        useDynamite(this.gameState, 0);
      }
    });
    $('btn-p2-launch').addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'LOCAL_GAME' && this.gameState) {
        launchHook(this.gameState, 1);
      }
    });
    this.btnP2Dynamite.addEventListener('click', () => {
      soundEngine.unlock();
      if (this.mode === 'LOCAL_GAME' && this.gameState) {
        useDynamite(this.gameState, 1);
      }
    });

    // Keyboard controls
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (this.mode === 'ONLINE_GAME' && this.gameState?.phase === 'PLAYING') {
        if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Space') {
          e.preventDefault();
          soundEngine.unlock();
          this.net.send({ type: 'INPUT_LAUNCH' });
        } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          e.preventDefault();
          soundEngine.unlock();
          this.net.send({ type: 'INPUT_DYNAMITE' });
        }
      } else if (this.mode === 'LOCAL_GAME' && this.gameState?.phase === 'PLAYING') {
        if (e.code === 'KeyS') {
          e.preventDefault();
          soundEngine.unlock();
          launchHook(this.gameState, 0);
        } else if (e.code === 'KeyW') {
          e.preventDefault();
          soundEngine.unlock();
          useDynamite(this.gameState, 0);
        } else if (e.code === 'ArrowDown') {
          e.preventDefault();
          soundEngine.unlock();
          launchHook(this.gameState, 1);
        } else if (e.code === 'ArrowUp') {
          e.preventDefault();
          soundEngine.unlock();
          useDynamite(this.gameState, 1);
        }
      }
    });
  }

  private switchHomeTab(tab: 'online' | 'local'): void {
    const isOnline = tab === 'online';
    this.tabOnline.classList.toggle('active', isOnline);
    this.tabLocal.classList.toggle('active', !isOnline);
    this.tabOnline.setAttribute('aria-selected', String(isOnline));
    this.tabLocal.setAttribute('aria-selected', String(!isOnline));
    this.panelOnline.classList.toggle('hidden', !isOnline);
    this.panelLocal.classList.toggle('hidden', isOnline);
  }

  private showError(el: HTMLElement, text: string): void {
    el.textContent = text;
    el.classList.toggle('hidden', text.length === 0);
  }

  private startLocalGame(): void {
    this.net.disconnect();
    this.mode = 'LOCAL_GAME';
    this.onlineSlot = null;
    this.roomCode = null;
    this.lobby = null;
    this.lastEventId = 0;
    this.lastCountdownBeep = -1;
    this.lastShopSignature = '';
    this.renderer.resetEffects();
    this.gameState = createInitialGameState('P1 老爹', 'P2 搭档', 1);
    this.syncUiChrome();
  }

  private returnHome(): void {
    this.net.leaveRoom();
    this.mode = 'HOME';
    this.onlineSlot = null;
    this.roomCode = null;
    this.lobby = null;
    this.gameState = null;
    this.lastEventId = 0;
    this.lastCountdownBeep = -1;
    this.lastShopSignature = '';
    this.renderer.resetEffects();
    this.showError(this.homeError, '');
    this.showError(this.lobbyError, '');
    window.history.replaceState({}, '', this.buildCleanUrl());
    this.syncUiChrome();
  }

  private handleConnectionChange(connected: boolean): void {
    if (!connected && this.mode === 'ONLINE_GAME' && this.gameState) {
      this.gameState.paused = true;
      this.gameState.pauseReason = '网络断开，正在尝试自动重连...';
      this.syncUiChrome();
    }
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'ROOM_JOINED': {
        this.roomCode = msg.code;
        this.onlineSlot = msg.slot;
        this.net.saveSession(msg.code, msg.token);
        window.history.replaceState({}, '', this.buildCleanUrl(msg.code));
        if (this.mode === 'HOME') {
          this.mode = 'LOBBY';
        }
        this.syncUiChrome();
        break;
      }

      case 'LOBBY_UPDATE': {
        this.lobby = msg.lobby;
        if (this.mode !== 'ONLINE_GAME') {
          this.mode = 'LOBBY';
        }
        this.renderLobby();
        this.syncUiChrome();
        break;
      }

      case 'GAME_STATE': {
        const isFirstGameState = this.mode !== 'ONLINE_GAME';
        this.mode = 'ONLINE_GAME';
        this.gameState = msg.state;
        if (isFirstGameState) {
          this.lastEventId = 0;
          this.lastCountdownBeep = -1;
          this.lastShopSignature = '';
          this.renderer.resetEffects();
        }
        this.processGameEvents(msg.state);
        this.syncUiChrome();
        break;
      }

      case 'ERROR': {
        if (msg.code === 'INVALID_TOKEN' || msg.code === 'ROOM_NOT_FOUND') {
          this.net.clearSession();
          if (this.mode !== 'HOME') {
            this.mode = 'HOME';
            this.gameState = null;
            this.lobby = null;
            this.syncUiChrome();
          }
        }
        if (this.mode === 'LOBBY') {
          this.showError(this.lobbyError, msg.message);
        } else {
          this.showError(this.homeError, msg.message);
        }
        break;
      }

      case 'PONG':
        break;
    }
  }

  private processGameEvents(state: GameState): void {
    const fresh: VisualEvent[] = [];
    for (const ev of state.events) {
      if (ev.id > this.lastEventId) {
        fresh.push(ev);
        this.lastEventId = ev.id;
      }
    }
    if (fresh.length === 0) return;

    this.renderer.ingestEvents(fresh);
    for (const ev of fresh) {
      switch (ev.type) {
        case 'HOOK_LAUNCH':
          soundEngine.playLaunch();
          break;
        case 'ITEM_HIT': {
          const heavy =
            ev.itemKind === 'gold_large' ||
            ev.itemKind === 'rock_large' ||
            ev.itemKind === 'rock_small';
          soundEngine.playHit(heavy);
          break;
        }
        case 'COOP_ASSIST':
          soundEngine.playCoopAssist();
          break;
        case 'ITEM_COLLECT':
        case 'MYSTERY_REWARD':
          soundEngine.playCollect(
            ev.value ?? 0,
            ev.itemKind === 'diamond' || ev.itemKind === 'pig_diamond'
          );
          break;
        case 'DYNAMITE_BLAST':
        case 'TNT_BLAST':
          soundEngine.playExplosion();
          break;
        case 'SHOP_BUY':
          soundEngine.playShopBuy();
          break;
        case 'LEVEL_CLEAR':
          soundEngine.playLevelClear();
          break;
        case 'VICTORY':
          soundEngine.playVictory();
          break;
        case 'GAME_OVER':
          soundEngine.playGameOver();
          break;
        case 'GOBLIN_STEAL':
          soundEngine.playGoblinSteal();
          break;
        case 'GOBLIN_CAUGHT':
          soundEngine.playCollect(ev.value ?? 260, true);
          break;
        case 'CASINO_WIN':
          soundEngine.playCasinoWin((ev.value ?? 0) >= 400);
          break;
        case 'CASINO_LOSE':
          soundEngine.playCasinoLose();
          break;
        case 'DOUBLE_REWARD_START':
          soundEngine.playDoubleReward();
          break;
      }
    }
  }

  private renderLobby(): void {
    if (!this.lobby) return;
    $('lobby-code').textContent = this.lobby.code;
    const inviteUrl = this.buildInviteUrl(this.lobby.code);
    $('invite-url-preview').textContent = inviteUrl;

    this.lobby.seats.forEach((seat, idx) => {
      const card = $(`seat-${idx}`);
      const nameEl = $(`seat-${idx}-name`);
      const stateEl = $(`seat-${idx}-state`);

      card.classList.toggle('ready', seat.occupied && seat.connected && seat.ready);
      if (!seat.occupied) {
        nameEl.textContent = idx === 0 ? '等待矿工加入...' : '等待好友加入...';
        stateEl.textContent = '空位';
      } else {
        const isYou = this.onlineSlot === idx;
        nameEl.textContent = isYou ? `${seat.name}（你）` : seat.name;
        if (!seat.connected) {
          stateEl.textContent = '切后台 / 重连中...';
        } else {
          stateEl.textContent = seat.ready ? '已准备就绪' : '尚未准备';
        }
      }
    });

    const hostRow = $('host-level-row');
    hostRow.classList.toggle('hidden', this.onlineSlot !== 0);
    const levelSelect = $('select-start-level') as HTMLSelectElement;
    levelSelect.value = String(this.lobby.startLevel);

    const readyBtn = $('btn-toggle-ready');
    const myReady = this.onlineSlot !== null ? this.lobby.seats[this.onlineSlot].ready : false;
    readyBtn.textContent = myReady ? '取消准备' : '准备就绪';
  }

  private renderShop(state: GameState): void {
    $('shop-score').textContent = `$${state.score.toLocaleString('en-US')}`;

    const tipIndex = (state.level - 1) % SHOP_TIPS.length;
    $('shop-tip').textContent = SHOP_TIPS[tipIndex];

    const signature = JSON.stringify({
      level: state.level,
      score: state.score,
      dynamite: state.teamDynamite,
      offers: state.shopOffers,
    });

    if (signature !== this.lastShopSignature) {
      this.lastShopSignature = signature;
      const grid = $('shop-items-grid');
      grid.innerHTML = '';

      for (const offer of state.shopOffers) {
        const card = document.createElement('div');
        card.className = `shop-item${offer.purchased ? ' sold' : ''}`;

        const top = document.createElement('div');
        const title = document.createElement('h3');
        title.className = 'shop-item-title';
        title.textContent = offer.name;

        const desc = document.createElement('p');
        desc.className = 'shop-item-desc';
        desc.textContent = offer.description;

        top.append(title, desc);

        const bottom = document.createElement('div');
        bottom.className = 'shop-item-bottom';

        const price = document.createElement('span');
        price.className = 'shop-price tabular';
        price.textContent = `$${offer.price}`;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'secondary-btn shop-buy-btn';

        const canAfford = state.score >= offer.price;
        if (offer.purchased) {
          btn.textContent = '已购入';
          btn.disabled = true;
        } else if (!canAfford) {
          btn.textContent = '金币不足';
          btn.disabled = true;
        } else {
          btn.textContent = '购买';
          btn.addEventListener('click', () => this.handleBuyShopItem(offer.id));
        }

        bottom.append(price, btn);
        card.append(top, bottom);
        grid.append(card);
      }
    }

    // Render Underground Casino inside Shop
    $('casino-spins-left').textContent = `剩余 ${state.casinoSpinsLeft} / ${CASINO_MAX_SPINS_PER_SHOP} 次`;
    const smallBtn = $('btn-casino-small') as HTMLButtonElement;
    const bigBtn = $('btn-casino-big') as HTMLButtonElement;
    smallBtn.disabled = state.casinoSpinsLeft <= 0 || state.score < CASINO_SMALL_STAKE;
    bigBtn.disabled = state.casinoSpinsLeft <= 0 || state.score < CASINO_BIG_STAKE;

    if (state.lastCasinoResult) {
      const r = state.lastCasinoResult;
      $('reel-0').textContent = r.reels[0];
      $('reel-1').textContent = r.reels[1];
      $('reel-2').textContent = r.reels[2];
      $('casino-result-text').textContent = `${r.playerName}「${r.outcomeTitle}」-- ${r.outcomeDesc}`;
    } else {
      $('reel-0').textContent = '🪙';
      $('reel-1').textContent = '💎';
      $('reel-2').textContent = '🍀';
      $('casino-result-text').textContent =
        '花点小钱搏一把，可能开出 3.5 倍钻矿大奖，也可能招来偷钻精灵！';
    }

    const readyBtn = $('btn-shop-ready') as HTMLButtonElement;
    if (this.mode === 'LOCAL_GAME') {
      $('shop-ready-status').textContent = '本地双人：挑好道具后直接进入下一关';
      readyBtn.textContent = `进入第 ${state.level + 1} 关`;
      readyBtn.disabled = false;
    } else {
      const p0Ready = state.players[0].ready;
      const p1Ready = state.players[1].ready;
      const myReady = this.onlineSlot !== null ? state.players[this.onlineSlot].ready : false;
      const countdownNote =
        state.shopCountdown !== null ? `（${Math.ceil(state.shopCountdown)} 秒后自动开挖）` : '';

      $('shop-ready-status').textContent = `${state.players[0].name}：${
        p0Ready ? '已准备' : '挑选道具中'
      }  |  ${state.players[1].name}：${p1Ready ? '已准备' : '挑选道具中'} ${countdownNote}`;

      readyBtn.textContent = myReady ? '已准备，等待队友...' : `准备进入第 ${state.level + 1} 关`;
      readyBtn.disabled = myReady;
    }
  }

  private handleCasinoSpin(stake: CasinoStake): void {
    soundEngine.unlock();
    if (this.mode === 'ONLINE_GAME') {
      this.net.send({ type: 'CASINO_SPIN', stake });
    } else if (this.mode === 'LOCAL_GAME' && this.gameState) {
      const res = spinCasino(this.gameState, 0, stake);
      if (res.ok) {
        this.processGameEvents(this.gameState);
        this.syncUiChrome();
      }
    }
  }

  private handleBuyShopItem(itemId: ShopItemId): void {
    soundEngine.unlock();
    if (this.mode === 'ONLINE_GAME') {
      this.net.send({ type: 'SHOP_BUY', itemId });
    } else if (this.mode === 'LOCAL_GAME' && this.gameState) {
      const res = buyShopItem(this.gameState, 0, itemId);
      if (res.ok) {
        this.processGameEvents(this.gameState);
        this.syncUiChrome();
      }
    }
  }

  private renderGameOver(state: GameState): void {
    const heading = $('over-heading');
    if (state.phase === 'VICTORY') {
      heading.textContent = `八关大满贯 · 黄金传奇达成！`;
      $('over-summary').textContent = `恭喜双人搭档成功打通全部 ${state.maxLevels} 关！最终团队总金币 $${state.score.toLocaleString(
        'en-US'
      )}。`;
    } else {
      heading.innerHTML = `本轮淘金止步第 <span id="over-level" class="tabular">${state.level}</span> / ${state.maxLevels} 关`;
      $('over-summary').textContent = `团队总金币 $${state.score.toLocaleString(
        'en-US'
      )}，距离第 ${state.level} 关目标 $${state.targetScore.toLocaleString('en-US')} 差 $${Math.max(
        0,
        state.targetScore - state.score
      ).toLocaleString('en-US')}。`;
    }

    const container = $('over-players');
    container.innerHTML = '';
    for (const p of state.players) {
      const box = document.createElement('div');
      box.className = 'over-player-box';
      box.innerHTML = `
        <div class="${p.slot === 0 ? 'p1-text' : 'p2-text'}" style="font-weight:800;margin-bottom:6px;">
          ${this.escapeHtml(p.name)}
        </div>
        <div class="over-stat-line"><span>抓获矿石</span><strong class="tabular">${p.stats.itemsCaught} 件</strong></div>
        <div class="over-stat-line"><span>贡献金币</span><strong class="tabular">$${p.stats.valueEarned.toLocaleString('en-US')}</strong></div>
        <div class="over-stat-line"><span>双人合力</span><strong class="tabular">${p.stats.coopAssists} 次</strong></div>
        <div class="over-stat-line"><span>钻石收获</span><strong class="tabular">${p.stats.diamondsCaught} 颗</strong></div>
        <div class="over-stat-line"><span>抓获精灵</span><strong class="tabular">${p.stats.goblinsCaught} 只</strong></div>
      `;
      container.append(box);
    }
  }

  private escapeHtml(text: string): string {
    return text
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  private updateHud(state: GameState): void {
    this.hudScore.textContent = `$${state.score.toLocaleString('en-US')}`;
    this.hudScore.classList.toggle('target-met', state.score >= state.targetScore);
    this.hudTarget.textContent = `/ $${state.targetScore.toLocaleString('en-US')}`;
    this.hudLevel.textContent = `${state.level} / ${state.maxLevels}`;

    const secs = Math.ceil(state.timeLeft);
    this.hudTime.textContent =
      state.phase === 'PLAYING' && state.doubleRewardActive ? `${secs}s · x2` : `${secs}s`;
    this.hudTime.classList.toggle('time-urgent', state.phase === 'PLAYING' && secs <= 10);
    if (state.phase === 'PLAYING' && secs > 0 && secs <= 5 && secs !== this.lastCountdownBeep) {
      this.lastCountdownBeep = secs;
      soundEngine.playTick();
    }

    this.hudDynamite.textContent = String(state.teamDynamite);

    const activeLabels: string[] = [];
    const eventLabel = LEVEL_EVENT_META[state.levelEvent].shortLabel;
    if (eventLabel) activeLabels.push(eventLabel);
    if (state.buffs.strength) activeLabels.push('大力水');
    if (state.buffs.clover) activeLabels.push('幸运草');
    if (state.buffs.rockBook) activeLabels.push('石头书');
    if (state.buffs.diamondPolish) activeLabels.push('钻石粉');
    this.hudBuffs.textContent = activeLabels.join(' · ');

    // Update dynamite button states
    if (this.mode === 'ONLINE_GAME' && this.onlineSlot !== null) {
      const me = state.players[this.onlineSlot];
      this.btnTouchDynamite.disabled = !(
        state.phase === 'PLAYING' &&
        state.teamDynamite > 0 &&
        me.hook.status === 'RETRACTING' &&
        me.hook.caughtItemId !== null
      );
    } else if (this.mode === 'LOCAL_GAME') {
      const p0 = state.players[0];
      const p1 = state.players[1];
      this.btnP1Dynamite.disabled = !(
        state.phase === 'PLAYING' &&
        state.teamDynamite > 0 &&
        p0.hook.status === 'RETRACTING' &&
        p0.hook.caughtItemId !== null
      );
      this.btnP2Dynamite.disabled = !(
        state.phase === 'PLAYING' &&
        state.teamDynamite > 0 &&
        p1.hook.status === 'RETRACTING' &&
        p1.hook.caughtItemId !== null
      );
    }
  }

  private syncUiChrome(): void {
    const inGame = this.mode === 'ONLINE_GAME' || this.mode === 'LOCAL_GAME';
    const state = this.gameState;

    const showHome = this.mode === 'HOME';
    const showLobby = this.mode === 'LOBBY';
    const showShop = inGame && state?.phase === 'SHOP';
    const showPause = inGame && Boolean(state?.paused);
    const showOver = inGame && (state?.phase === 'GAME_OVER' || state?.phase === 'VICTORY');

    this.screenHome.classList.toggle('hidden', !showHome);
    this.screenLobby.classList.toggle('hidden', !showLobby);
    this.screenShop.classList.toggle('hidden', !showShop);
    this.screenPause.classList.toggle('hidden', !showPause);
    this.screenGameover.classList.toggle('hidden', !showOver);

    this.canvasFrame.classList.toggle(
      'has-overlay',
      showHome || showLobby || showShop || showPause || showOver
    );

    this.hudCluster.classList.toggle('hidden', !inGame || !state);
    this.btnExitGame.classList.toggle('hidden', !inGame);

    this.controlsBar.classList.toggle('hidden', !inGame || state?.phase !== 'PLAYING');
    this.onlineTouchControls.classList.toggle('hidden', this.mode !== 'ONLINE_GAME');
    this.localTouchControls.classList.toggle('hidden', this.mode !== 'LOCAL_GAME');

    if (inGame && state) {
      this.updateHud(state);
      if (showPause) {
        $('pause-reason').textContent = state.pauseReason ?? '游戏暂停中...';
      }
      if (showShop) {
        this.renderShop(state);
      }
      if (showOver) {
        this.renderGameOver(state);
      }
    }
  }

  private loop(ts: number): void {
    const dt = Math.min(0.05, Math.max(0, (ts - this.lastFrameTs) / 1000));
    this.lastFrameTs = ts;

    if (this.mode === 'LOCAL_GAME' && this.gameState) {
      const prevPhase = this.gameState.phase;
      const prevEvents = this.gameState.nextEventId;
      stepGame(this.gameState, dt);
      if (this.gameState.nextEventId !== prevEvents) {
        this.processGameEvents(this.gameState);
      }
      if (this.gameState.phase !== prevPhase || this.gameState.phase === 'PLAYING') {
        this.syncUiChrome();
      }
    }

    this.renderer.render(
      this.gameState,
      dt,
      this.mode === 'ONLINE_GAME' ? this.onlineSlot : null
    );
    requestAnimationFrame((nextTs) => this.loop(nextTs));
  }
}

new GoldMinerApp();
