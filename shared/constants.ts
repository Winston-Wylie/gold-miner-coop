import type { LevelEventKind, MineItemKind, PlayerSlot } from './types.js';

export const WORLD_WIDTH = 960;
export const WORLD_HEIGHT = 640;
export const SURFACE_Y = 128;

export const MAX_LEVELS = 8;

export const PLAYER_ANCHORS: Record<PlayerSlot, { x: number; y: number }> = {
  0: { x: 350, y: 108 },
  1: { x: 610, y: 108 },
};

export const HOOK_BASE_LENGTH = 36;
export const HOOK_MAX_ANGLE = 1.32;
export const HOOK_SWING_SPEED = 1.65;
export const HOOK_EXTEND_SPEED = 540;
export const HOOK_EMPTY_RETRACT_SPEED = 660;
export const HOOK_BASE_PULL_SPEED = 420;
export const HOOK_MIN_PULL_SPEED = 34;
export const HOOK_MAX_PULL_SPEED = 520;
export const HOOK_TIP_RADIUS = 11;

export const STRENGTH_MULTIPLIER = 1.75;
export const COOP_ASSIST_MIN_WEIGHT = 2.2;
export const COOP_ASSIST_MULTIPLIER = 2.15;

export const TNT_BLAST_RADIUS = 132;
export const LEVEL_DURATION_SECONDS = 45;
export const DOUBLE_REWARD_SECONDS = 10;
export const LEVEL_CLEAR_DELAY_SECONDS = 2.5;
export const SHOP_AUTO_COUNTDOWN_SECONDS = 25;
export const MAX_DYNAMITE = 6;
export const MAX_EVENT_BUFFER = 30;

export const GOBLIN_HUNT_SPEED = 84;
export const GOBLIN_FLEE_START_SPEED = 24;
export const GOBLIN_FLEE_MAX_SPEED = 168;
export const GOBLIN_FLEE_ACCEL_DURATION = 5.0;

export const CASINO_SMALL_STAKE = 150;
export const CASINO_BIG_STAKE = 350;
export const CASINO_MAX_SPINS_PER_SHOP = 2;

export const LEVEL_EVENT_META: Record<
  LevelEventKind,
  { shortLabel: string; title: string; desc: string }
> = {
  NONE: {
    shortLabel: '',
    title: '经典矿井',
    desc: '双人默契配合，凑齐目标金币过关！',
  },
  DARKNESS: {
    shortLabel: '黑暗矿井',
    title: '停电暗矿！',
    desc: '矿灯与钩爪尖端照亮周围，每隔 9 秒会短暂闪光！',
  },
  GOBLIN_RAID: {
    shortLabel: '精灵入侵',
    title: '盗宝精灵入侵！',
    desc: '狡猾精灵会偷走钻石并逃跑，钩住它可连人带钻全部拿下！',
  },
  GOLD_RUSH: {
    shortLabel: '淘金狂潮',
    title: '淘金狂潮！',
    desc: '本关所有金块与钻石增值 25%，钩爪摆动更快！',
  },
  TURBO_WINCH: {
    shortLabel: '超频绞盘',
    title: '超频绞盘！',
    desc: '出钩与回拉全面提速 35%，小心别误触炸药桶！',
  },
  MYSTERY_STORM: {
    shortLabel: '盲盒狂欢',
    title: '神秘盲盒狂欢！',
    desc: '矿洞涌现大量神秘袋，运气好能连开大奖！',
  },
  UNDERWATER: {
    shortLabel: '水下秘境',
    title: '水下秘境 · 深海寻宝！',
    desc: '水流减缓出钩，但浮力让大金块和石头更好拉起！',
  },
  TREASURE_CARNIVAL: {
    shortLabel: '宝藏狂欢',
    title: '宝藏狂欢节！',
    desc: '岩石统统变成金钻盲盒，本关全场奖励额外 +20%！',
  },
};

export interface ItemSpec {
  radius: number;
  weight: number;
  baseValue: number;
}

export const ITEM_SPECS: Record<MineItemKind, ItemSpec> = {
  gold_large: { radius: 36, weight: 5.2, baseValue: 500 },
  gold_medium: { radius: 24, weight: 2.8, baseValue: 250 },
  gold_small: { radius: 15, weight: 1.4, baseValue: 100 },
  gold_mini: { radius: 11, weight: 0.95, baseValue: 50 },
  rock_large: { radius: 30, weight: 8.4, baseValue: 20 },
  rock_small: { radius: 19, weight: 5.4, baseValue: 11 },
  diamond: { radius: 11, weight: 0.82, baseValue: 600 },
  pig: { radius: 16, weight: 1.0, baseValue: 2 },
  pig_diamond: { radius: 16, weight: 1.05, baseValue: 602 },
  mystery_bag: { radius: 19, weight: 2.2, baseValue: 0 },
  tnt: { radius: 21, weight: 1.0, baseValue: 0 },
  goblin: { radius: 18, weight: 1.1, baseValue: 260 },
};

const PRESET_LEVEL_TARGETS = [
  850,
  1900,
  3150,
  4600,
  6300,
  8200,
  10300,
  12800,
];

export function getLevelTarget(level: number): number {
  if (level <= 0) return 0;
  if (level <= PRESET_LEVEL_TARGETS.length) {
    return PRESET_LEVEL_TARGETS[level - 1];
  }
  return PRESET_LEVEL_TARGETS[PRESET_LEVEL_TARGETS.length - 1];
}
