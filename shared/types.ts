export type PlayerSlot = 0 | 1;

export type HookStatus = 'SWINGING' | 'EXTENDING' | 'RETRACTING';

export type AssistRole = 'NONE' | 'PRIMARY' | 'ASSIST';

export type MineItemKind =
  | 'gold_large'
  | 'gold_medium'
  | 'gold_small'
  | 'gold_mini'
  | 'rock_large'
  | 'rock_small'
  | 'diamond'
  | 'pig'
  | 'pig_diamond'
  | 'mystery_bag'
  | 'tnt'
  | 'goblin';

export type LevelEventKind =
  | 'NONE'
  | 'DARKNESS'
  | 'GOBLIN_RAID'
  | 'GOLD_RUSH'
  | 'TURBO_WINCH'
  | 'MYSTERY_STORM'
  | 'UNDERWATER'
  | 'TREASURE_CARNIVAL';

export type ShopItemId =
  | 'dynamite'
  | 'strength'
  | 'clover'
  | 'rock_book'
  | 'diamond_polish';

export type CasinoStake = 'SMALL' | 'BIG';

export type GamePhase = 'PLAYING' | 'LEVEL_CLEAR' | 'SHOP' | 'GAME_OVER' | 'VICTORY';

export type MinerExpression = 'IDLE' | 'PULLING' | 'HAPPY' | 'SHOCKED';

export interface HookState {
  status: HookStatus;
  angle: number;
  swingDir: 1 | -1;
  length: number;
  tipX: number;
  tipY: number;
  caughtItemId: string | null;
  assistRole: AssistRole;
}

export interface PlayerStats {
  itemsCaught: number;
  valueEarned: number;
  diamondsCaught: number;
  coopAssists: number;
  rocksBlasted: number;
  goblinsCaught: number;
}

export interface PlayerState {
  slot: PlayerSlot;
  name: string;
  anchorX: number;
  anchorY: number;
  hook: HookState;
  connected: boolean;
  ready: boolean;
  expression: MinerExpression;
  expressionTimer: number;
  stats: PlayerStats;
}

export interface MineItem {
  id: string;
  kind: MineItemKind;
  x: number;
  y: number;
  radius: number;
  weight: number;
  baseValue: number;
  collected: boolean;
  destroyed: boolean;
  heldBy: PlayerSlot[];
  patrolMinX?: number;
  patrolMaxX?: number;
  patrolSpeed?: number;
  patrolDir?: 1 | -1;
  bagRewardSeed?: number;
  goblinState?: 'HUNTING' | 'FLEEING';
  goblinDir?: 1 | -1;
  goblinLootValue?: number;
  goblinLootKind?: MineItemKind | null;
  goblinFleeElapsed?: number;
}

export interface ActiveBuffs {
  strength: boolean;
  clover: boolean;
  rockBook: boolean;
  diamondPolish: boolean;
}

export interface ShopOffer {
  id: ShopItemId;
  name: string;
  description: string;
  price: number;
  purchased: boolean;
}

export interface CasinoResult {
  id: number;
  slot: PlayerSlot;
  playerName: string;
  stake: number;
  reels: [string, string, string];
  payout: number;
  netDelta: number;
  outcomeTitle: string;
  outcomeDesc: string;
  jackpot: boolean;
  cursedGoblin: boolean;
}

export type VisualEventType =
  | 'HOOK_LAUNCH'
  | 'ITEM_HIT'
  | 'COOP_ASSIST'
  | 'ITEM_COLLECT'
  | 'DYNAMITE_BLAST'
  | 'TNT_BLAST'
  | 'SHOP_BUY'
  | 'LEVEL_CLEAR'
  | 'GAME_OVER'
  | 'MYSTERY_REWARD'
  | 'GOBLIN_STEAL'
  | 'GOBLIN_ESCAPE'
  | 'GOBLIN_CAUGHT'
  | 'CASINO_WIN'
  | 'CASINO_LOSE'
  | 'DOUBLE_REWARD_START'
  | 'VICTORY';

export interface VisualEvent {
  id: number;
  type: VisualEventType;
  x: number;
  y: number;
  text?: string;
  slot?: PlayerSlot;
  itemKind?: MineItemKind;
  value?: number;
}

export interface GameState {
  phase: GamePhase;
  level: number;
  maxLevels: number;
  timeLeft: number;
  score: number;
  targetScore: number;
  startOfLevelScore: number;
  teamDynamite: number;
  buffs: ActiveBuffs;
  levelEvent: LevelEventKind;
  levelEventTitle: string;
  levelEventDesc: string;
  levelBannerTimer: number;
  darknessRevealLeft: number;
  darknessFlashTimer: number;
  doubleRewardActive: boolean;
  doubleRewardAnnounced: boolean;
  extraGoblinCurse: boolean;
  casinoSpinsLeft: number;
  lastCasinoResult: CasinoResult | null;
  players: [PlayerState, PlayerState];
  items: MineItem[];
  shopOffers: ShopOffer[];
  shopCountdown: number | null;
  phaseTimer: number;
  paused: boolean;
  pauseReason: string | null;
  events: VisualEvent[];
  nextEventId: number;
  seed: number;
}

export interface LobbySeatInfo {
  slot: PlayerSlot;
  occupied: boolean;
  name: string;
  ready: boolean;
  connected: boolean;
}

export interface LobbySnapshot {
  code: string;
  startLevel: number;
  seats: [LobbySeatInfo, LobbySeatInfo];
  canStart: boolean;
}

export type ClientMessage =
  | { type: 'CREATE_ROOM'; playerName: string }
  | { type: 'JOIN_ROOM'; code: string; playerName: string }
  | { type: 'RECONNECT'; code: string; token: string }
  | { type: 'SET_READY'; ready: boolean; startLevel?: number }
  | { type: 'START_GAME'; startLevel?: number }
  | { type: 'INPUT_LAUNCH' }
  | { type: 'INPUT_DYNAMITE' }
  | { type: 'SHOP_BUY'; itemId: ShopItemId }
  | { type: 'CASINO_SPIN'; stake: CasinoStake }
  | { type: 'SHOP_READY' }
  | { type: 'LEAVE_ROOM' }
  | { type: 'RESTART_GAME' }
  | { type: 'PING'; ts: number };

export type ServerMessage =
  | { type: 'ROOM_JOINED'; code: string; slot: PlayerSlot; token: string }
  | { type: 'LOBBY_UPDATE'; lobby: LobbySnapshot }
  | { type: 'GAME_STATE'; state: GameState }
  | { type: 'ERROR'; code: string; message: string }
  | { type: 'PONG'; ts: number };
