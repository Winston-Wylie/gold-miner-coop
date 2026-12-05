import {
  CASINO_BIG_STAKE,
  CASINO_MAX_SPINS_PER_SHOP,
  CASINO_SMALL_STAKE,
  COOP_ASSIST_MIN_WEIGHT,
  COOP_ASSIST_MULTIPLIER,
  DOUBLE_REWARD_SECONDS,
  GOBLIN_FLEE_ACCEL_DURATION,
  GOBLIN_FLEE_MAX_SPEED,
  GOBLIN_FLEE_START_SPEED,
  GOBLIN_HUNT_SPEED,
  HOOK_BASE_LENGTH,
  HOOK_BASE_PULL_SPEED,
  HOOK_EMPTY_RETRACT_SPEED,
  HOOK_EXTEND_SPEED,
  HOOK_MAX_ANGLE,
  HOOK_MAX_PULL_SPEED,
  HOOK_MIN_PULL_SPEED,
  HOOK_SWING_SPEED,
  HOOK_TIP_RADIUS,
  LEVEL_CLEAR_DELAY_SECONDS,
  LEVEL_DURATION_SECONDS,
  LEVEL_EVENT_META,
  MAX_DYNAMITE,
  MAX_EVENT_BUFFER,
  MAX_LEVELS,
  PLAYER_ANCHORS,
  SHOP_AUTO_COUNTDOWN_SECONDS,
  STRENGTH_MULTIPLIER,
  SURFACE_Y,
  TNT_BLAST_RADIUS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getLevelTarget,
} from './constants.js';
import { generateLevelSetup, mulberry32 } from './levels.js';
import type {
  CasinoResult,
  CasinoStake,
  GameState,
  HookState,
  LevelEventKind,
  MineItem,
  PlayerSlot,
  PlayerState,
  ShopItemId,
  ShopOffer,
  VisualEvent,
} from './types.js';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function updateHookTip(player: PlayerState): void {
  const { hook, anchorX, anchorY } = player;
  hook.tipX = anchorX + Math.sin(hook.angle) * hook.length;
  hook.tipY = anchorY + Math.cos(hook.angle) * hook.length;
}

function createHook(slot: PlayerSlot, anchorX: number, anchorY: number): HookState {
  const angle = slot === 0 ? -0.35 : 0.35;
  const swingDir: 1 | -1 = slot === 0 ? 1 : -1;
  return {
    status: 'SWINGING',
    angle,
    swingDir,
    length: HOOK_BASE_LENGTH,
    tipX: anchorX + Math.sin(angle) * HOOK_BASE_LENGTH,
    tipY: anchorY + Math.cos(angle) * HOOK_BASE_LENGTH,
    caughtItemId: null,
    assistRole: 'NONE',
  };
}

function createPlayer(slot: PlayerSlot, name: string): PlayerState {
  const anchor = PLAYER_ANCHORS[slot];
  return {
    slot,
    name,
    anchorX: anchor.x,
    anchorY: anchor.y,
    hook: createHook(slot, anchor.x, anchor.y),
    connected: true,
    ready: false,
    expression: 'IDLE',
    expressionTimer: 0,
    stats: {
      itemsCaught: 0,
      valueEarned: 0,
      diamondsCaught: 0,
      coopAssists: 0,
      rocksBlasted: 0,
      goblinsCaught: 0,
    },
  };
}

function pushEvent(
  state: GameState,
  event: Omit<VisualEvent, 'id'>
): void {
  state.events.push({
    ...event,
    id: state.nextEventId++,
  });
  if (state.events.length > MAX_EVENT_BUFFER) {
    state.events.splice(0, state.events.length - MAX_EVENT_BUFFER);
  }
}

export function createInitialGameState(
  p1Name: string,
  p2Name: string,
  startLevel = 1,
  seed = Date.now() & 0x7fffffff,
  forcedEvent?: LevelEventKind
): GameState {
  const safeLevel = clamp(Math.floor(startLevel), 1, MAX_LEVELS);
  const initialScore = safeLevel > 1 ? getLevelTarget(safeLevel - 1) : 0;
  const setup = generateLevelSetup(safeLevel, seed, { forcedEvent });
  const meta = LEVEL_EVENT_META[setup.event];

  return {
    phase: 'PLAYING',
    level: safeLevel,
    maxLevels: MAX_LEVELS,
    timeLeft: LEVEL_DURATION_SECONDS,
    score: initialScore,
    targetScore: getLevelTarget(safeLevel),
    startOfLevelScore: initialScore,
    teamDynamite: 1,
    buffs: {
      strength: false,
      clover: false,
      rockBook: false,
      diamondPolish: false,
    },
    levelEvent: setup.event,
    levelEventTitle: meta.title,
    levelEventDesc: meta.desc,
    levelBannerTimer: setup.event === 'NONE' ? 0 : 3.2,
    darknessRevealLeft: setup.event === 'DARKNESS' ? 2.2 : 0,
    darknessFlashTimer: setup.event === 'DARKNESS' ? 9.0 : 0,
    doubleRewardActive: false,
    doubleRewardAnnounced: false,
    extraGoblinCurse: false,
    casinoSpinsLeft: CASINO_MAX_SPINS_PER_SHOP,
    lastCasinoResult: null,
    players: [createPlayer(0, p1Name), createPlayer(1, p2Name)],
    items: setup.items,
    shopOffers: [],
    shopCountdown: null,
    phaseTimer: 0,
    paused: false,
    pauseReason: null,
    events: [],
    nextEventId: 1,
    seed,
  };
}

function resetHookToSwing(player: PlayerState): void {
  player.hook.status = 'SWINGING';
  player.hook.angle = clamp(player.hook.angle, -HOOK_MAX_ANGLE, HOOK_MAX_ANGLE);
  player.hook.length = HOOK_BASE_LENGTH;
  player.hook.caughtItemId = null;
  player.hook.assistRole = 'NONE';
  updateHookTip(player);
}

function releaseHooksForItem(state: GameState, itemId: string): void {
  for (const player of state.players) {
    if (player.hook.caughtItemId === itemId) {
      player.hook.caughtItemId = null;
      player.hook.assistRole = 'NONE';
      player.hook.status = 'RETRACTING';
      player.hook.angle = clamp(player.hook.angle, -HOOK_MAX_ANGLE, HOOK_MAX_ANGLE);
      player.hook.length = Math.max(HOOK_BASE_LENGTH, player.hook.length);
      updateHookTip(player);
      player.expression = 'IDLE';
      player.expressionTimer = 0;
    }
  }
}

function findItemById(state: GameState, itemId: string | null): MineItem | undefined {
  if (!itemId) return undefined;
  return state.items.find((item) => item.id === itemId);
}

export function launchHook(state: GameState, slot: PlayerSlot): boolean {
  if (state.phase !== 'PLAYING' || state.paused) return false;
  const player = state.players[slot];
  if (player.hook.status !== 'SWINGING') return false;

  player.hook.status = 'EXTENDING';
  pushEvent(state, {
    type: 'HOOK_LAUNCH',
    slot,
    x: player.hook.tipX,
    y: player.hook.tipY,
  });
  return true;
}

export function useDynamite(state: GameState, slot: PlayerSlot): boolean {
  if (state.phase !== 'PLAYING' || state.paused) return false;
  if (state.teamDynamite <= 0) return false;

  const player = state.players[slot];
  if (player.hook.status !== 'RETRACTING' || !player.hook.caughtItemId) {
    return false;
  }

  const item = findItemById(state, player.hook.caughtItemId);
  if (!item || item.collected || item.destroyed) {
    return false;
  }

  state.teamDynamite -= 1;
  item.destroyed = true;
  item.heldBy = [];
  player.stats.rocksBlasted += 1;

  pushEvent(state, {
    type: 'DYNAMITE_BLAST',
    slot,
    x: item.x,
    y: item.y,
    itemKind: item.kind,
    text: '炸毁!',
  });

  releaseHooksForItem(state, item.id);
  return true;
}

function triggerTntExplosion(state: GameState, startTnt: MineItem): void {
  const queue: MineItem[] = [startTnt];
  const visited = new Set<string>([startTnt.id]);

  while (queue.length > 0) {
    const barrel = queue.shift()!;
    if (barrel.destroyed || barrel.collected) continue;

    barrel.destroyed = true;
    barrel.heldBy = [];

    pushEvent(state, {
      type: 'TNT_BLAST',
      x: barrel.x,
      y: barrel.y,
      text: 'BOOM!',
    });

    for (const other of state.items) {
      if (other.collected || other.destroyed || visited.has(other.id)) continue;
      const dx = other.x - barrel.x;
      const dy = other.y - barrel.y;
      const effectiveRadius = TNT_BLAST_RADIUS + other.radius * 0.45;
      if (dx * dx + dy * dy <= effectiveRadius * effectiveRadius) {
        if (other.kind === 'tnt') {
          visited.add(other.id);
          queue.push(other);
        } else {
          other.destroyed = true;
          other.heldBy = [];
          releaseHooksForItem(state, other.id);
        }
      }
    }
  }

  for (const player of state.players) {
    player.expression = 'SHOCKED';
    player.expressionTimer = 1.1;
  }
}

function resolveMysteryBag(
  state: GameState,
  item: MineItem,
  collectorSlot: PlayerSlot
): { goldBonus: number; label: string } {
  const rng = mulberry32((item.bagRewardSeed ?? state.seed) ^ (state.level * 131));
  const roll = rng();

  if (state.buffs.clover) {
    if (roll < 0.62) {
      const goldBonus = 450 + Math.floor(rng() * 8) * 50;
      return { goldBonus, label: `幸运袋 +$${goldBonus}` };
    }
    if (roll < 0.84 && state.teamDynamite < MAX_DYNAMITE) {
      state.teamDynamite += 1;
      return { goldBonus: 150, label: '幸运炸药 +1 & +$150' };
    }
    state.buffs.strength = true;
    return { goldBonus: 200, label: '幸运大力水 & +$200' };
  }

  if (roll < 0.55) {
    const goldBonus = 150 + Math.floor(rng() * 11) * 50;
    return { goldBonus, label: `神秘袋 +$${goldBonus}` };
  }
  if (roll < 0.8 && state.teamDynamite < MAX_DYNAMITE) {
    state.teamDynamite += 1;
    return { goldBonus: 0, label: '获得炸药 +1' };
  }
  state.buffs.strength = true;
  state.players[collectorSlot].expression = 'HAPPY';
  return { goldBonus: 0, label: '获得大力神水!' };
}

function collectCaughtItem(
  state: GameState,
  primaryPlayer: PlayerState,
  item: MineItem
): void {
  item.collected = true;
  const participants = [...item.heldBy];
  const isCoop = participants.length === 2;
  item.heldBy = [];

  let earned = item.baseValue;
  let popupText = '';
  let eventType: VisualEvent['type'] = 'ITEM_COLLECT';

  const isGoldKind =
    item.kind === 'gold_large' ||
    item.kind === 'gold_medium' ||
    item.kind === 'gold_small' ||
    item.kind === 'gold_mini';

  let goblinHadLoot = false;
  let mysteryLabel = '';

  if (item.kind === 'rock_large' || item.kind === 'rock_small') {
    if (state.buffs.rockBook) {
      earned = item.baseValue * 3;
    }
  } else if (item.kind === 'diamond' || item.kind === 'pig_diamond') {
    if (state.buffs.diamondPolish) {
      earned = Math.round(item.baseValue * 1.5);
    }
    if (state.levelEvent === 'GOLD_RUSH') {
      earned = Math.round(earned * 1.25);
    }
  } else if (isGoldKind) {
    if (state.levelEvent === 'GOLD_RUSH') {
      earned = Math.round(earned * 1.25);
    }
  } else if (item.kind === 'mystery_bag') {
    eventType = 'MYSTERY_REWARD';
    const reward = resolveMysteryBag(state, item, primaryPlayer.slot);
    earned = reward.goldBonus;
    mysteryLabel = reward.label;
  } else if (item.kind === 'goblin') {
    eventType = 'GOBLIN_CAUGHT';
    let loot = item.goblinLootValue ?? 0;
    goblinHadLoot = loot > 0;
    if (
      loot > 0 &&
      state.buffs.diamondPolish &&
      (item.goblinLootKind === 'diamond' || item.goblinLootKind === 'pig_diamond')
    ) {
      loot = Math.round(loot * 1.5);
    }
    earned += loot;
    if (state.levelEvent === 'GOLD_RUSH') {
      earned = Math.round(earned * 1.25);
    }
  }

  if (state.levelEvent === 'TREASURE_CARNIVAL' && earned > 0) {
    earned = Math.round(earned * 1.2);
  }

  const isDouble = state.doubleRewardActive && earned > 0;
  if (isDouble) {
    earned *= 2;
  }

  if (item.kind === 'goblin') {
    popupText = goblinHadLoot ? `人赃并获 +$${earned}` : `抓获精灵 +$${earned}`;
    if (isDouble) popupText += ' (x2!)';
  } else if (item.kind === 'mystery_bag') {
    if (isDouble) {
      popupText = `${mysteryLabel} (实得 +$${earned} x2!)`;
    } else {
      popupText = mysteryLabel;
    }
  } else if (isDouble && earned > 0) {
    popupText = `+$${earned} (x2!)`;
  }

  state.score += earned;

  const isDiamondOrLootedDiamond =
    item.kind === 'diamond' ||
    item.kind === 'pig_diamond' ||
    (item.kind === 'goblin' &&
      (item.goblinLootKind === 'diamond' || item.goblinLootKind === 'pig_diamond'));

  if (isCoop) {
    const half = Math.floor(earned / 2);
    const remainder = earned - half;
    for (const slot of participants) {
      const p = state.players[slot];
      p.stats.itemsCaught += 1;
      p.stats.coopAssists += 1;
      p.stats.valueEarned += slot === primaryPlayer.slot ? half + remainder : half;
      if (isDiamondOrLootedDiamond) {
        p.stats.diamondsCaught += 1;
      }
      if (item.kind === 'goblin') {
        p.stats.goblinsCaught += 1;
      }
      p.expression = 'HAPPY';
      p.expressionTimer = 0.85;
      resetHookToSwing(p);
    }
  } else {
    primaryPlayer.stats.itemsCaught += 1;
    primaryPlayer.stats.valueEarned += earned;
    if (isDiamondOrLootedDiamond) {
      primaryPlayer.stats.diamondsCaught += 1;
    }
    if (item.kind === 'goblin') {
      primaryPlayer.stats.goblinsCaught += 1;
    }
    primaryPlayer.expression = 'HAPPY';
    primaryPlayer.expressionTimer = 0.85;
    resetHookToSwing(primaryPlayer);
  }

  pushEvent(state, {
    type: eventType,
    slot: primaryPlayer.slot,
    x: primaryPlayer.anchorX,
    y: primaryPlayer.anchorY + 26,
    itemKind: item.kind,
    value: earned,
    text: popupText || (earned > 0 ? `+$${earned}` : undefined),
  });
}

function getPullSpeed(state: GameState, item: MineItem): number {
  let speed = clamp(
    HOOK_BASE_PULL_SPEED / item.weight,
    HOOK_MIN_PULL_SPEED,
    HOOK_MAX_PULL_SPEED
  );
  if (state.buffs.strength) {
    speed *= STRENGTH_MULTIPLIER;
  }
  if (state.levelEvent === 'TURBO_WINCH') {
    speed *= 1.35;
  } else if (state.levelEvent === 'UNDERWATER') {
    speed *= 1.3;
  } else if (state.levelEvent === 'TREASURE_CARNIVAL') {
    speed *= 1.2;
  }
  if (item.heldBy.length >= 2) {
    speed *= COOP_ASSIST_MULTIPLIER;
  }
  return speed;
}

function buildShopOffers(state: GameState): ShopOffer[] {
  const rng = mulberry32(state.seed ^ (state.level * 9973));
  const roundTo5 = (n: number) => Math.max(25, Math.round(n / 5) * 5);
  const lv = state.level;

  const allOffers: ShopOffer[] = [
    {
      id: 'dynamite',
      name: '定时炸药',
      description: '拉回误抓的重石头时按上键炸毁（可跨关保留，团队上限 6 个）',
      price: roundTo5(135 + lv * 45 + rng() * 35),
      purchased: false,
    },
    {
      id: 'strength',
      name: '大力神水',
      description: '下一关所有矿石回拉速度大幅提升 75%',
      price: roundTo5(210 + lv * 60 + rng() * 50),
      purchased: false,
    },
    {
      id: 'clover',
      name: '幸运三叶草',
      description: '下一关神秘袋开出高额金币与道具的概率大幅提升',
      price: roundTo5(110 + lv * 40 + rng() * 30),
      purchased: false,
    },
    {
      id: 'rock_book',
      name: '石头收藏书',
      description: '下一关所有石头收购价翻三倍',
      price: roundTo5(75 + lv * 25 + rng() * 25),
      purchased: false,
    },
    {
      id: 'diamond_polish',
      name: '优质钻石粉',
      description: '下一关所有钻石、叼钻小猪与追回钻石价值提升 50%',
      price: roundTo5(240 + lv * 65 + rng() * 55),
      purchased: false,
    },
  ];

  if (lv === 1) {
    return [allOffers[0], allOffers[1], allOffers[2], allOffers[4]];
  }
  return allOffers;
}

export function enterShop(state: GameState): void {
  state.phase = 'SHOP';
  state.phaseTimer = 0;
  state.shopCountdown = null;
  state.casinoSpinsLeft = CASINO_MAX_SPINS_PER_SHOP;
  state.lastCasinoResult = null;
  state.extraGoblinCurse = false;
  state.buffs = {
    strength: false,
    clover: false,
    rockBook: false,
    diamondPolish: false,
  };
  for (const p of state.players) {
    p.ready = false;
    p.expression = 'IDLE';
    p.expressionTimer = 0;
    resetHookToSwing(p);
  }
  state.shopOffers = buildShopOffers(state);
}

export function buyShopItem(
  state: GameState,
  slot: PlayerSlot,
  itemId: ShopItemId
): { ok: boolean; reason?: string } {
  if (state.phase !== 'SHOP') {
    return { ok: false, reason: '当前不在商店阶段' };
  }
  const offer = state.shopOffers.find((o) => o.id === itemId);
  if (!offer) {
    return { ok: false, reason: '商品不存在' };
  }
  if (offer.purchased) {
    return { ok: false, reason: '本关该商品已售罄' };
  }
  if (itemId === 'dynamite' && state.teamDynamite >= MAX_DYNAMITE) {
    return { ok: false, reason: `团队炸药已达上限 (${MAX_DYNAMITE})` };
  }
  if (state.score < offer.price) {
    return { ok: false, reason: '团队金币不足' };
  }

  state.score -= offer.price;
  offer.purchased = true;

  switch (itemId) {
    case 'dynamite':
      state.teamDynamite = Math.min(MAX_DYNAMITE, state.teamDynamite + 1);
      break;
    case 'strength':
      state.buffs.strength = true;
      break;
    case 'clover':
      state.buffs.clover = true;
      break;
    case 'rock_book':
      state.buffs.rockBook = true;
      break;
    case 'diamond_polish':
      state.buffs.diamondPolish = true;
      break;
  }

  pushEvent(state, {
    type: 'SHOP_BUY',
    slot,
    x: WORLD_WIDTH / 2,
    y: 120,
    text: `${state.players[slot].name} 购入 ${offer.name}`,
  });

  return { ok: true };
}

export function spinCasino(
  state: GameState,
  slot: PlayerSlot,
  stakeType: CasinoStake
): { ok: boolean; reason?: string; result?: CasinoResult } {
  if (state.phase !== 'SHOP') {
    return { ok: false, reason: '只能在过关杂货铺游玩地下赌场' };
  }
  if (state.casinoSpinsLeft <= 0) {
    return { ok: false, reason: '本关地下赌场次数已用完' };
  }
  const stake = stakeType === 'BIG' ? CASINO_BIG_STAKE : CASINO_SMALL_STAKE;
  if (state.score < stake) {
    return { ok: false, reason: `团队金币不足 $${stake}` };
  }

  state.score -= stake;
  state.casinoSpinsLeft -= 1;

  const rng = mulberry32(
    state.seed ^
      (state.level * 4099) ^
      (state.nextEventId * 257) ^
      (state.casinoSpinsLeft * 7919) ^
      (slot * 17)
  );
  const roll = rng();

  let reels: [string, string, string];
  let payout = 0;
  let outcomeTitle = '';
  let outcomeDesc = '';
  let jackpot = false;
  let cursedGoblin = false;
  let isWin = false;

  if (roll < 0.1) {
    reels = ['💎', '💎', '💎'];
    payout = Math.round(stake * 3.5);
    outcomeTitle = '超级钻矿大奖!';
    outcomeDesc = `净赚 $${payout - stake}，全场沸腾！`;
    jackpot = true;
    isWin = true;
  } else if (roll < 0.28) {
    reels = ['🪙', '🪙', '🪙'];
    payout = Math.round(stake * 2.2);
    outcomeTitle = '金条满仓!';
    outcomeDesc = `收获 $${payout}，团队钱包直接起飞！`;
    isWin = true;
  } else if (roll < 0.44) {
    reels = ['🧨', '🧨', '🧨'];
    const before = state.teamDynamite;
    state.teamDynamite = Math.min(MAX_DYNAMITE, state.teamDynamite + 2);
    const gained = state.teamDynamite - before;
    payout = stake;
    outcomeTitle = '军火大礼包!';
    outcomeDesc =
      gained > 0
        ? `退还赌注 $${stake}，并白拿炸药 +${gained}！`
        : `炸药已满，退还赌注 $${stake} 再送幸运加成！`;
    isWin = true;
  } else if (roll < 0.6) {
    reels = ['🍀', '🍀', '⭐'];
    let granted = '';
    if (!state.buffs.strength) {
      state.buffs.strength = true;
      granted = '大力神水';
    } else if (!state.buffs.diamondPolish) {
      state.buffs.diamondPolish = true;
      granted = '优质钻石粉';
    } else if (!state.buffs.clover) {
      state.buffs.clover = true;
      granted = '幸运三叶草';
    } else if (!state.buffs.rockBook) {
      state.buffs.rockBook = true;
      granted = '石头收藏书';
    }
    if (granted) {
      payout = Math.round(stake * 0.8);
      outcomeTitle = '矿神祝福!';
      outcomeDesc = `获赠下关「${granted}」并返还 $${payout}！`;
    } else {
      payout = Math.round(stake * 1.6);
      outcomeTitle = '福星高照!';
      outcomeDesc = `全 Buff 已齐，直接返现 $${payout}！`;
    }
    isWin = true;
  } else if (roll < 0.76) {
    reels = ['🪙', '🪙', '🪨'];
    payout = Math.round(stake * 1.25);
    outcomeTitle = '小赚一笔';
    outcomeDesc = `稳稳回血 $${payout}！`;
    isWin = true;
  } else if (roll < 0.9) {
    reels = ['🪨', '🪨', '🪨'];
    payout = 0;
    outcomeTitle = '全是烂石头';
    outcomeDesc = `血亏 $${stake}，下把一定翻盘！`;
  } else {
    reels = ['👾', '👾', '🪨'];
    payout = 0;
    cursedGoblin = true;
    state.extraGoblinCurse = true;
    outcomeTitle = '招来盗宝精灵!';
    outcomeDesc = `不仅没中奖，下一关还会多出一只 $350 赏金精灵！`;
  }

  state.score += payout;
  const result: CasinoResult = {
    id: state.nextEventId,
    slot,
    playerName: state.players[slot].name,
    stake,
    reels,
    payout,
    netDelta: payout - stake,
    outcomeTitle,
    outcomeDesc,
    jackpot,
    cursedGoblin,
  };
  state.lastCasinoResult = result;

  pushEvent(state, {
    type: isWin ? 'CASINO_WIN' : 'CASINO_LOSE',
    slot,
    x: WORLD_WIDTH / 2,
    y: 120,
    value: result.netDelta,
    text: `${result.outcomeTitle}`,
  });

  return { ok: true, result };
}

export function advanceToNextLevel(
  state: GameState,
  forcedEvent?: LevelEventKind
): void {
  if (state.level >= state.maxLevels) {
    return;
  }
  state.level += 1;
  state.phase = 'PLAYING';
  state.timeLeft = LEVEL_DURATION_SECONDS;
  state.startOfLevelScore = state.score;
  state.targetScore = getLevelTarget(state.level);
  state.shopOffers = [];
  state.shopCountdown = null;
  state.phaseTimer = 0;

  const setup = generateLevelSetup(state.level, state.seed, {
    forcedEvent,
    prevEvent: state.levelEvent,
    extraGoblinCurse: state.extraGoblinCurse,
  });
  const meta = LEVEL_EVENT_META[setup.event];

  state.items = setup.items;
  state.levelEvent = setup.event;
  state.levelEventTitle = meta.title;
  state.levelEventDesc = meta.desc;
  state.levelBannerTimer = setup.event === 'NONE' ? 0 : 3.2;
  state.darknessRevealLeft = setup.event === 'DARKNESS' ? 2.2 : 0;
  state.darknessFlashTimer = setup.event === 'DARKNESS' ? 9.0 : 0;
  state.doubleRewardActive = false;
  state.doubleRewardAnnounced = false;
  state.extraGoblinCurse = false;
  state.lastCasinoResult = null;

  for (const player of state.players) {
    player.ready = false;
    player.expression = 'IDLE';
    player.expressionTimer = 0;
    resetHookToSwing(player);
  }
}

export function setShopReady(state: GameState, slot: PlayerSlot): void {
  if (state.phase !== 'SHOP') return;
  state.players[slot].ready = true;

  if (state.players[0].ready && state.players[1].ready) {
    advanceToNextLevel(state);
    return;
  }

  if (state.shopCountdown === null) {
    state.shopCountdown = SHOP_AUTO_COUNTDOWN_SECONDS;
  }
}

function finishPlayingLevel(state: GameState): void {
  if (state.score >= state.targetScore) {
    if (state.level >= state.maxLevels) {
      state.phase = 'VICTORY';
      state.phaseTimer = 0;
      pushEvent(state, {
        type: 'VICTORY',
        x: WORLD_WIDTH / 2,
        y: WORLD_HEIGHT / 2 - 40,
        text: '八关大满贯! 黄金传奇达成!',
      });
    } else {
      state.phase = 'LEVEL_CLEAR';
      state.phaseTimer = LEVEL_CLEAR_DELAY_SECONDS;
      pushEvent(state, {
        type: 'LEVEL_CLEAR',
        x: WORLD_WIDTH / 2,
        y: WORLD_HEIGHT / 2 - 40,
        text: `第 ${state.level} 关目标达成!`,
      });
    }
  } else {
    state.phase = 'GAME_OVER';
    state.phaseTimer = 0;
    pushEvent(state, {
      type: 'GAME_OVER',
      x: WORLD_WIDTH / 2,
      y: WORLD_HEIGHT / 2 - 40,
      text: '未达目标金额',
    });
  }
}

function findGoblinTarget(state: GameState, goblin: MineItem): MineItem | null {
  const priorityGroups: MineItem['kind'][][] = [
    ['diamond', 'pig_diamond'],
    ['gold_large'],
  ];
  for (const kinds of priorityGroups) {
    let best: MineItem | null = null;
    let bestDistSq = Infinity;
    for (const candidate of state.items) {
      if (
        candidate.collected ||
        candidate.destroyed ||
        candidate.heldBy.length > 0 ||
        !kinds.includes(candidate.kind)
      ) {
        continue;
      }
      const dx = candidate.x - goblin.x;
      const dy = candidate.y - goblin.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = candidate;
      }
    }
    if (best) return best;
  }
  return null;
}

function stepGoblins(state: GameState, dt: number): void {
  for (const item of state.items) {
    if (
      item.kind !== 'goblin' ||
      item.collected ||
      item.destroyed ||
      item.heldBy.length > 0
    ) {
      continue;
    }

    if (item.goblinState === 'FLEEING') {
      item.goblinFleeElapsed = (item.goblinFleeElapsed ?? 0) + dt;
      const progress = Math.min(1, item.goblinFleeElapsed / GOBLIN_FLEE_ACCEL_DURATION);
      const fleeSpeed =
        GOBLIN_FLEE_START_SPEED +
        (GOBLIN_FLEE_MAX_SPEED - GOBLIN_FLEE_START_SPEED) * progress * progress;
      const dir = item.goblinDir ?? 1;
      item.x += dir * fleeSpeed * dt;
      if (item.x <= 24 || item.x >= WORLD_WIDTH - 24) {
        item.destroyed = true;
        pushEvent(state, {
          type: 'GOBLIN_ESCAPE',
          x: clamp(item.x, 36, WORLD_WIDTH - 36),
          y: item.y,
          text: item.goblinLootKind ? '钻石被精灵带跑了!' : '精灵溜走了!',
        });
      }
      continue;
    }

    const target = findGoblinTarget(state, item);
    if (!target) {
      const dir = item.goblinDir ?? 1;
      item.x += dir * (GOBLIN_HUNT_SPEED * 0.75) * dt;
      if (item.x <= 110) {
        item.x = 110;
        item.goblinDir = 1;
      } else if (item.x >= WORLD_WIDTH - 110) {
        item.x = WORLD_WIDTH - 110;
        item.goblinDir = -1;
      }
      continue;
    }

    const dx = target.x - item.x;
    const dy = target.y - item.y;
    const dist = Math.hypot(dx, dy);
    item.goblinDir = dx >= 0 ? 1 : -1;

    const stealRadius = item.radius + target.radius * 0.65;
    if (dist <= stealRadius) {
      target.destroyed = true;
      item.goblinLootValue = target.baseValue;
      item.goblinLootKind = target.kind;
      item.goblinState = 'FLEEING';
      item.goblinFleeElapsed = 0;
      item.goblinDir = (item.goblinDir ?? 1) === 1 ? -1 : 1;

      pushEvent(state, {
        type: 'GOBLIN_STEAL',
        x: item.x,
        y: item.y,
        itemKind: target.kind,
        text: target.kind === 'gold_large' ? '精灵偷走大金块!' : '精灵偷走钻石!',
      });
    } else if (dist > 0) {
      const step = Math.min(dist, GOBLIN_HUNT_SPEED * dt);
      item.x += (dx / dist) * step;
      item.y += (dy / dist) * step;
    }
  }
}

function segmentCircleHitT(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  r: number
): number | null {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - cx;
  const fy = ay - cy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;

  const a = dx * dx + dy * dy;
  if (a < 1e-8) return null;

  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t >= 0 && t <= 1) return t;
  return null;
}

function getEffectiveHitRadius(item: MineItem): number {
  if (item.kind === 'diamond' || item.kind === 'pig_diamond') {
    return item.radius + HOOK_TIP_RADIUS + 2;
  }
  if (item.kind === 'rock_large' || item.kind === 'rock_small') {
    return item.radius + HOOK_TIP_RADIUS - 2;
  }
  return item.radius + HOOK_TIP_RADIUS;
}

export function stepGame(state: GameState, rawDt: number): void {
  const dt = Math.min(0.05, Math.max(0, rawDt));
  if (dt === 0) return;

  if (state.paused) return;

  if (state.phase === 'LEVEL_CLEAR') {
    state.phaseTimer = Math.max(0, state.phaseTimer - dt);
    if (state.phaseTimer <= 0) {
      enterShop(state);
    }
    return;
  }

  if (state.phase === 'SHOP') {
    if (state.shopCountdown !== null) {
      state.shopCountdown = Math.max(0, state.shopCountdown - dt);
      if (state.shopCountdown <= 0) {
        advanceToNextLevel(state);
      }
    }
    return;
  }

  if (state.phase !== 'PLAYING') {
    return;
  }

  if (state.levelBannerTimer > 0) {
    state.levelBannerTimer = Math.max(0, state.levelBannerTimer - dt);
  }

  if (state.levelEvent === 'DARKNESS') {
    if (state.darknessRevealLeft > 0) {
      state.darknessRevealLeft = Math.max(0, state.darknessRevealLeft - dt);
    } else {
      state.darknessFlashTimer = Math.max(0, state.darknessFlashTimer - dt);
      if (state.darknessFlashTimer <= 0) {
        state.darknessRevealLeft = 1.35;
        state.darknessFlashTimer = 9.0;
      }
    }
  }

  for (const player of state.players) {
    if (player.expressionTimer > 0) {
      player.expressionTimer = Math.max(0, player.expressionTimer - dt);
      if (player.expressionTimer === 0 && player.hook.caughtItemId === null) {
        player.expression = 'IDLE';
      }
    }
  }

  state.timeLeft = Math.max(0, state.timeLeft - dt);
  const isDouble = state.timeLeft > 0 && state.timeLeft <= DOUBLE_REWARD_SECONDS;
  state.doubleRewardActive = isDouble;
  if (isDouble && !state.doubleRewardAnnounced) {
    state.doubleRewardAnnounced = true;
    pushEvent(state, {
      type: 'DOUBLE_REWARD_START',
      x: WORLD_WIDTH / 2,
      y: SURFACE_Y + 66,
      text: '最后 10 秒！奖励翻倍 x2！',
    });
  }

  for (const item of state.items) {
    if (
      item.collected ||
      item.destroyed ||
      item.heldBy.length > 0 ||
      item.patrolSpeed === undefined ||
      item.patrolMinX === undefined ||
      item.patrolMaxX === undefined ||
      item.patrolDir === undefined
    ) {
      continue;
    }
    item.x += item.patrolDir * item.patrolSpeed * dt;
    if (item.x >= item.patrolMaxX) {
      item.x = item.patrolMaxX;
      item.patrolDir = -1;
    } else if (item.x <= item.patrolMinX) {
      item.x = item.patrolMinX;
      item.patrolDir = 1;
    }
  }

  stepGoblins(state, dt);

  const swingMult =
    state.levelEvent === 'GOLD_RUSH'
      ? 1.18
      : state.levelEvent === 'UNDERWATER'
        ? 0.82
        : 1;
  const extendMult =
    state.levelEvent === 'TURBO_WINCH'
      ? 1.35
      : state.levelEvent === 'TREASURE_CARNIVAL'
        ? 1.2
        : state.levelEvent === 'UNDERWATER'
          ? 0.82
          : 1;
  const emptyRetractMult =
    state.levelEvent === 'TURBO_WINCH'
      ? 1.25
      : state.levelEvent === 'TREASURE_CARNIVAL'
        ? 1.15
        : state.levelEvent === 'UNDERWATER'
          ? 0.9
          : 1;

  for (const player of state.players) {
    const hook = player.hook;
    if (hook.status === 'SWINGING') {
      hook.angle += hook.swingDir * HOOK_SWING_SPEED * swingMult * dt;
      if (hook.angle >= HOOK_MAX_ANGLE) {
        hook.angle = HOOK_MAX_ANGLE;
        hook.swingDir = -1;
      } else if (hook.angle <= -HOOK_MAX_ANGLE) {
        hook.angle = -HOOK_MAX_ANGLE;
        hook.swingDir = 1;
      }
      updateHookTip(player);
    } else if (hook.status === 'EXTENDING') {
      const prevLength = hook.length;
      const prevTipX = hook.tipX;
      const prevTipY = hook.tipY;
      hook.length += HOOK_EXTEND_SPEED * extendMult * dt;
      updateHookTip(player);

      let collided: MineItem | null = null;
      let bestT = Infinity;
      for (const item of state.items) {
        if (item.collected || item.destroyed) continue;
        const canHit =
          item.kind === 'tnt' ||
          item.heldBy.length === 0 ||
          (item.heldBy.length === 1 &&
            !item.heldBy.includes(player.slot) &&
            item.weight >= COOP_ASSIST_MIN_WEIGHT);
        if (!canHit) continue;

        const hitT = segmentCircleHitT(
          prevTipX,
          prevTipY,
          hook.tipX,
          hook.tipY,
          item.x,
          item.y,
          getEffectiveHitRadius(item)
        );
        if (hitT !== null && hitT < bestT) {
          bestT = hitT;
          collided = item;
        }
      }

      if (collided) {
        if (Number.isFinite(bestT)) {
          hook.length = prevLength + (hook.length - prevLength) * bestT;
          updateHookTip(player);
        }
        if (collided.kind === 'tnt') {
          hook.status = 'RETRACTING';
          hook.caughtItemId = null;
          hook.assistRole = 'NONE';
          triggerTntExplosion(state, collided);
        } else if (collided.heldBy.length === 0) {
          collided.heldBy.push(player.slot);
          hook.status = 'RETRACTING';
          hook.caughtItemId = collided.id;
          hook.assistRole = 'PRIMARY';
          player.expression = 'PULLING';
          player.expressionTimer = 0;
          pushEvent(state, {
            type: 'ITEM_HIT',
            slot: player.slot,
            x: collided.x,
            y: collided.y,
            itemKind: collided.kind,
          });
        } else {
          collided.heldBy.push(player.slot);
          hook.status = 'RETRACTING';
          hook.caughtItemId = collided.id;
          hook.assistRole = 'ASSIST';
          player.expression = 'PULLING';
          player.expressionTimer = 0;
          pushEvent(state, {
            type: 'COOP_ASSIST',
            slot: player.slot,
            x: collided.x,
            y: collided.y,
            itemKind: collided.kind,
            text: '双人合力加速!',
          });
        }
      } else if (
        hook.tipX <= 16 ||
        hook.tipX >= WORLD_WIDTH - 16 ||
        hook.tipY >= WORLD_HEIGHT - 16
      ) {
        hook.status = 'RETRACTING';
      }
    }
  }

  for (const player of state.players) {
    const hook = player.hook;
    if (hook.status !== 'RETRACTING') continue;

    if (!hook.caughtItemId) {
      hook.length = Math.max(
        HOOK_BASE_LENGTH,
        hook.length - HOOK_EMPTY_RETRACT_SPEED * emptyRetractMult * dt
      );
      updateHookTip(player);
      if (hook.length <= HOOK_BASE_LENGTH) {
        resetHookToSwing(player);
        if (player.expression === 'PULLING') {
          player.expression = 'IDLE';
        }
      }
      continue;
    }

    if (hook.assistRole === 'PRIMARY') {
      const item = findItemById(state, hook.caughtItemId);
      if (!item || item.collected || item.destroyed) {
        hook.caughtItemId = null;
        hook.assistRole = 'NONE';
        continue;
      }

      const pullSpeed = getPullSpeed(state, item);
      hook.length = Math.max(HOOK_BASE_LENGTH, hook.length - pullSpeed * dt);
      updateHookTip(player);
      const grabOffset = item.radius * 0.45;
      item.x = hook.tipX + Math.sin(hook.angle) * grabOffset;
      item.y = hook.tipY + Math.cos(hook.angle) * grabOffset;

      if (item.heldBy.length === 2) {
        const partnerSlot = item.heldBy.find((s) => s !== player.slot);
        if (partnerSlot !== undefined) {
          const partner = state.players[partnerSlot];
          const dx = item.x - partner.anchorX;
          const dy = item.y - partner.anchorY;
          partner.hook.angle = Math.atan2(dx, dy);
          partner.hook.length = Math.hypot(dx, dy);
          partner.hook.tipX = item.x;
          partner.hook.tipY = item.y;
        }
      }

      if (hook.length <= HOOK_BASE_LENGTH) {
        collectCaughtItem(state, player, item);
      }
    }
  }

  for (const player of state.players) {
    const hook = player.hook;
    if (hook.status === 'RETRACTING' && hook.assistRole === 'ASSIST') {
      const item = findItemById(state, hook.caughtItemId);
      if (!item || item.collected || item.destroyed) {
        resetHookToSwing(player);
        player.expression = 'IDLE';
      }
    }
  }

  const remainingCollectibles = state.items.some(
    (item) => !item.collected && !item.destroyed && item.kind !== 'tnt'
  );
  if (!remainingCollectibles) {
    finishPlayingLevel(state);
    return;
  }

  if (state.timeLeft <= 0) {
    finishPlayingLevel(state);
  }
}
