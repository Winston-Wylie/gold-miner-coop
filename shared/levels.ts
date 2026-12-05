import {
  ITEM_SPECS,
  MAX_LEVELS,
  WORLD_WIDTH,
} from './constants.js';
import type { LevelEventKind, MineItem, MineItemKind } from './types.js';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PresetPlacement {
  kind: MineItemKind;
  x: number;
  y: number;
  patrolMinX?: number;
  patrolMaxX?: number;
  patrolSpeed?: number;
  patrolDir?: 1 | -1;
}

const PRESET_LEVELS: PresetPlacement[][] = [
  // Level 1: Classic warm-up with big nuggets, small nuggets, and a couple of rocks
  [
    { kind: 'gold_large', x: 165, y: 455 },
    { kind: 'gold_large', x: 795, y: 470 },
    { kind: 'gold_large', x: 480, y: 525 },
    { kind: 'gold_medium', x: 290, y: 345 },
    { kind: 'gold_medium', x: 660, y: 355 },
    { kind: 'gold_small', x: 120, y: 270 },
    { kind: 'gold_small', x: 430, y: 275 },
    { kind: 'gold_small', x: 540, y: 290 },
    { kind: 'gold_small', x: 840, y: 280 },
    { kind: 'gold_mini', x: 225, y: 245 },
    { kind: 'gold_mini', x: 735, y: 250 },
    { kind: 'rock_small', x: 355, y: 415 },
    { kind: 'rock_small', x: 605, y: 425 },
    { kind: 'rock_large', x: 480, y: 390 },
    { kind: 'mystery_bag', x: 320, y: 530 },
  ],
  // Level 2: Introduces diamond & running pig
  [
    { kind: 'gold_large', x: 145, y: 485 },
    { kind: 'gold_large', x: 485, y: 530 },
    { kind: 'gold_large', x: 815, y: 495 },
    { kind: 'gold_medium', x: 270, y: 380 },
    { kind: 'gold_medium', x: 695, y: 375 },
    { kind: 'gold_medium', x: 520, y: 315 },
    { kind: 'gold_small', x: 185, y: 275 },
    { kind: 'gold_small', x: 405, y: 265 },
    { kind: 'gold_small', x: 780, y: 270 },
    { kind: 'diamond', x: 615, y: 525 },
    { kind: 'rock_large', x: 345, y: 465 },
    { kind: 'rock_large', x: 635, y: 455 },
    { kind: 'rock_small', x: 460, y: 405 },
    { kind: 'mystery_bag', x: 245, y: 540 },
    { kind: 'pig', x: 420, y: 345, patrolMinX: 160, patrolMaxX: 780, patrolSpeed: 74, patrolDir: 1 },
  ],
  // Level 3: Introduces TNT barrels & diamond pig
  [
    { kind: 'gold_large', x: 145, y: 505 },
    { kind: 'gold_large', x: 475, y: 540 },
    { kind: 'gold_large', x: 825, y: 515 },
    { kind: 'gold_medium', x: 295, y: 430 },
    { kind: 'gold_medium', x: 660, y: 430 },
    { kind: 'gold_small', x: 115, y: 315 },
    { kind: 'gold_small', x: 375, y: 275 },
    { kind: 'gold_small', x: 590, y: 275 },
    { kind: 'gold_small', x: 855, y: 315 },
    { kind: 'diamond', x: 215, y: 555 },
    { kind: 'diamond', x: 740, y: 555 },
    { kind: 'rock_large', x: 220, y: 395 },
    { kind: 'rock_large', x: 745, y: 395 },
    { kind: 'rock_small', x: 480, y: 395 },
    { kind: 'tnt', x: 365, y: 470 },
    { kind: 'tnt', x: 585, y: 470 },
    { kind: 'mystery_bag', x: 480, y: 295 },
    { kind: 'pig_diamond', x: 560, y: 345, patrolMinX: 140, patrolMaxX: 820, patrolSpeed: 90, patrolDir: -1 },
  ],
  // Level 4: Rich deep vein with clustered rocks and twin TNT chain opportunity
  [
    { kind: 'gold_large', x: 135, y: 515 },
    { kind: 'gold_large', x: 360, y: 535 },
    { kind: 'gold_large', x: 605, y: 535 },
    { kind: 'gold_large', x: 830, y: 515 },
    { kind: 'gold_medium', x: 255, y: 395 },
    { kind: 'gold_medium', x: 480, y: 420 },
    { kind: 'gold_medium', x: 715, y: 395 },
    { kind: 'diamond', x: 185, y: 295 },
    { kind: 'diamond', x: 480, y: 565 },
    { kind: 'diamond', x: 785, y: 295 },
    { kind: 'rock_large', x: 345, y: 425 },
    { kind: 'rock_large', x: 615, y: 425 },
    { kind: 'rock_small', x: 155, y: 395 },
    { kind: 'rock_small', x: 810, y: 395 },
    { kind: 'tnt', x: 425, y: 465 },
    { kind: 'tnt', x: 535, y: 465 },
    { kind: 'mystery_bag', x: 255, y: 550 },
    { kind: 'mystery_bag', x: 715, y: 550 },
    { kind: 'pig', x: 300, y: 250, patrolMinX: 120, patrolMaxX: 840, patrolSpeed: 98, patrolDir: 1 },
    { kind: 'pig_diamond', x: 680, y: 335, patrolMinX: 140, patrolMaxX: 820, patrolSpeed: 105, patrolDir: -1 },
  ],
  // Level 5: Diamond rush + heavy blockers + native goblin scout
  [
    { kind: 'gold_large', x: 155, y: 495 },
    { kind: 'gold_large', x: 480, y: 515 },
    { kind: 'gold_large', x: 805, y: 495 },
    { kind: 'gold_medium', x: 305, y: 475 },
    { kind: 'gold_medium', x: 655, y: 475 },
    { kind: 'gold_small', x: 230, y: 265 },
    { kind: 'gold_small', x: 730, y: 265 },
    { kind: 'diamond', x: 120, y: 565 },
    { kind: 'diamond', x: 390, y: 565 },
    { kind: 'diamond', x: 570, y: 565 },
    { kind: 'diamond', x: 845, y: 565 },
    { kind: 'diamond', x: 480, y: 265 },
    { kind: 'rock_large', x: 250, y: 395 },
    { kind: 'rock_large', x: 480, y: 395 },
    { kind: 'rock_large', x: 710, y: 395 },
    { kind: 'tnt', x: 355, y: 385 },
    { kind: 'tnt', x: 605, y: 385 },
    { kind: 'mystery_bag', x: 135, y: 345 },
    { kind: 'mystery_bag', x: 825, y: 345 },
    { kind: 'pig_diamond', x: 280, y: 315, patrolMinX: 120, patrolMaxX: 840, patrolSpeed: 112, patrolDir: 1 },
    { kind: 'pig_diamond', x: 680, y: 315, patrolMinX: 120, patrolMaxX: 840, patrolSpeed: 112, patrolDir: -1 },
    { kind: 'goblin', x: 480, y: 325 },
  ],
  // Level 6: Classic intense treasure vault
  [
    { kind: 'gold_large', x: 130, y: 525 },
    { kind: 'gold_large', x: 310, y: 535 },
    { kind: 'gold_large', x: 650, y: 535 },
    { kind: 'gold_large', x: 830, y: 525 },
    { kind: 'gold_medium', x: 480, y: 495 },
    { kind: 'gold_medium', x: 220, y: 410 },
    { kind: 'gold_medium', x: 740, y: 410 },
    { kind: 'diamond', x: 195, y: 575 },
    { kind: 'diamond', x: 410, y: 575 },
    { kind: 'diamond', x: 550, y: 575 },
    { kind: 'diamond', x: 765, y: 575 },
    { kind: 'diamond', x: 350, y: 260 },
    { kind: 'diamond', x: 610, y: 260 },
    { kind: 'rock_large', x: 375, y: 420 },
    { kind: 'rock_large', x: 585, y: 420 },
    { kind: 'rock_small', x: 130, y: 385 },
    { kind: 'rock_small', x: 830, y: 385 },
    { kind: 'tnt', x: 480, y: 395 },
    { kind: 'tnt', x: 285, y: 340 },
    { kind: 'tnt', x: 675, y: 340 },
    { kind: 'mystery_bag', x: 480, y: 575 },
    { kind: 'pig', x: 220, y: 295, patrolMinX: 100, patrolMaxX: 860, patrolSpeed: 115, patrolDir: 1 },
    { kind: 'pig_diamond', x: 700, y: 295, patrolMinX: 100, patrolMaxX: 860, patrolSpeed: 122, patrolDir: -1 },
  ],
  // Level 7: Twin TNT Canyons
  [
    { kind: 'gold_large', x: 140, y: 515 },
    { kind: 'gold_large', x: 380, y: 545 },
    { kind: 'gold_large', x: 580, y: 545 },
    { kind: 'gold_large', x: 820, y: 515 },
    { kind: 'gold_medium', x: 265, y: 445 },
    { kind: 'gold_medium', x: 480, y: 465 },
    { kind: 'gold_medium', x: 695, y: 445 },
    { kind: 'diamond', x: 105, y: 580 },
    { kind: 'diamond', x: 270, y: 570 },
    { kind: 'diamond', x: 480, y: 580 },
    { kind: 'diamond', x: 690, y: 570 },
    { kind: 'diamond', x: 855, y: 580 },
    { kind: 'diamond', x: 480, y: 255 },
    { kind: 'rock_large', x: 195, y: 375 },
    { kind: 'rock_large', x: 415, y: 375 },
    { kind: 'rock_large', x: 545, y: 375 },
    { kind: 'rock_large', x: 765, y: 375 },
    { kind: 'tnt', x: 305, y: 365 },
    { kind: 'tnt', x: 655, y: 365 },
    { kind: 'tnt', x: 480, y: 350 },
    { kind: 'mystery_bag', x: 135, y: 305 },
    { kind: 'mystery_bag', x: 825, y: 305 },
    { kind: 'pig_diamond', x: 340, y: 290, patrolMinX: 110, patrolMaxX: 850, patrolSpeed: 118, patrolDir: 1 },
  ],
  // Level 8: Grand Finale Treasure Vault (8-level finale)
  [
    { kind: 'gold_large', x: 125, y: 515 },
    { kind: 'gold_large', x: 295, y: 535 },
    { kind: 'gold_large', x: 480, y: 530 },
    { kind: 'gold_large', x: 665, y: 535 },
    { kind: 'gold_large', x: 835, y: 515 },
    { kind: 'gold_large', x: 480, y: 420 },
    { kind: 'gold_medium', x: 210, y: 430 },
    { kind: 'gold_medium', x: 750, y: 430 },
    { kind: 'gold_medium', x: 355, y: 385 },
    { kind: 'gold_medium', x: 605, y: 385 },
    { kind: 'diamond', x: 110, y: 585 },
    { kind: 'diamond', x: 210, y: 580 },
    { kind: 'diamond', x: 390, y: 585 },
    { kind: 'diamond', x: 570, y: 585 },
    { kind: 'diamond', x: 750, y: 580 },
    { kind: 'diamond', x: 850, y: 585 },
    { kind: 'diamond', x: 185, y: 265 },
    { kind: 'diamond', x: 775, y: 265 },
    { kind: 'rock_large', x: 130, y: 355 },
    { kind: 'rock_large', x: 830, y: 355 },
    { kind: 'rock_small', x: 325, y: 460 },
    { kind: 'rock_small', x: 635, y: 460 },
    { kind: 'tnt', x: 265, y: 345 },
    { kind: 'tnt', x: 480, y: 335 },
    { kind: 'tnt', x: 695, y: 345 },
    { kind: 'mystery_bag', x: 480, y: 585 },
    { kind: 'pig_diamond', x: 240, y: 295, patrolMinX: 100, patrolMaxX: 860, patrolSpeed: 132, patrolDir: 1 },
    { kind: 'pig_diamond', x: 720, y: 295, patrolMinX: 100, patrolMaxX: 860, patrolSpeed: 132, patrolDir: -1 },
    { kind: 'goblin', x: 480, y: 255 },
  ],
];

const EVENT_POOL: LevelEventKind[] = [
  'UNDERWATER',
  'DARKNESS',
  'GOBLIN_RAID',
  'TREASURE_CARNIVAL',
  'TURBO_WINCH',
  'MYSTERY_STORM',
];

export function pickLevelEvent(
  level: number,
  seed: number,
  prevEvent: LevelEventKind = 'NONE'
): LevelEventKind {
  if (level <= 1) return 'NONE';
  if (level >= MAX_LEVELS) return 'GOLD_RUSH';

  const rng = mulberry32(seed ^ 0x9e3779b9);
  const deck = [...EVENT_POOL];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  let candidate = deck[(level - 2) % deck.length];
  if (candidate === prevEvent) {
    candidate = deck[(level - 1) % deck.length];
  }
  return candidate;
}

function createMineItem(
  id: string,
  kind: MineItemKind,
  x: number,
  y: number,
  rng: () => number,
  patrol?: { minX: number; maxX: number; speed: number; dir: 1 | -1 }
): MineItem {
  const spec = ITEM_SPECS[kind];
  const weight =
    kind === 'mystery_bag'
      ? Number((1.2 + rng() * 2.2).toFixed(2))
      : spec.weight;

  return {
    id,
    kind,
    x,
    y,
    radius: spec.radius,
    weight,
    baseValue: spec.baseValue,
    collected: false,
    destroyed: false,
    heldBy: [],
    patrolMinX: patrol?.minX,
    patrolMaxX: patrol?.maxX,
    patrolSpeed: patrol?.speed,
    patrolDir: patrol?.dir,
    bagRewardSeed: kind === 'mystery_bag' ? Math.floor(rng() * 1_000_000) : undefined,
    goblinState: kind === 'goblin' ? 'HUNTING' : undefined,
    goblinDir: kind === 'goblin' ? (rng() > 0.5 ? 1 : -1) : undefined,
    goblinLootValue: kind === 'goblin' ? 0 : undefined,
    goblinLootKind: kind === 'goblin' ? null : undefined,
    goblinFleeElapsed: kind === 'goblin' ? 0 : undefined,
  };
}

function tryAddOpenItem(
  items: MineItem[],
  id: string,
  kind: MineItemKind,
  yMin: number,
  yMax: number,
  rng: () => number
): MineItem | null {
  const spec = ITEM_SPECS[kind];
  for (let attempt = 0; attempt < 60; attempt++) {
    const x = Math.round(80 + rng() * (WORLD_WIDTH - 160));
    const y = Math.round(yMin + rng() * (yMax - yMin));
    let overlaps = false;
    for (const existing of items) {
      if (existing.kind === 'pig' || existing.kind === 'pig_diamond' || existing.kind === 'goblin') {
        continue;
      }
      const dx = existing.x - x;
      const dy = existing.y - y;
      const minDist = existing.radius + spec.radius + 14;
      if (dx * dx + dy * dy < minDist * minDist) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      const created = createMineItem(id, kind, x, y, rng);
      items.push(created);
      return created;
    }
  }
  return null;
}

export interface LevelSetupOptions {
  forcedEvent?: LevelEventKind;
  prevEvent?: LevelEventKind;
  extraGoblinCurse?: boolean;
}

export function generateLevelSetup(
  level: number,
  seed: number,
  options: LevelSetupOptions = {}
): { items: MineItem[]; event: LevelEventKind } {
  const clampedLevel = Math.max(1, Math.min(MAX_LEVELS, Math.floor(level)));
  const rng = mulberry32(seed ^ (clampedLevel * 2654435761));
  const event =
    options.forcedEvent ??
    pickLevelEvent(clampedLevel, seed, options.prevEvent ?? 'NONE');

  const preset = PRESET_LEVELS[clampedLevel - 1];
  const items = preset.map((p, idx) =>
    createMineItem(
      `lv${clampedLevel}_item_${idx}`,
      p.kind,
      p.x,
      p.y,
      rng,
      p.patrolMinX !== undefined &&
        p.patrolMaxX !== undefined &&
        p.patrolSpeed !== undefined &&
        p.patrolDir !== undefined
        ? {
            minX: p.patrolMinX,
            maxX: p.patrolMaxX,
            speed: p.patrolSpeed,
            dir: p.patrolDir,
          }
        : undefined
    )
  );

  let extraIdx = 0;

  if (event === 'GOBLIN_RAID') {
    if (clampedLevel < 4) {
      tryAddOpenItem(items, `lv${clampedLevel}_raid_d_${extraIdx++}`, 'diamond', 440, 560, rng);
    }
    items.push(
      createMineItem(`lv${clampedLevel}_raid_g_${extraIdx++}`, 'goblin', 220, 320, rng)
    );
    items.push(
      createMineItem(`lv${clampedLevel}_raid_g_${extraIdx++}`, 'goblin', 740, 360, rng)
    );
  } else if (event === 'MYSTERY_STORM') {
    for (let i = 0; i < 3; i++) {
      tryAddOpenItem(
        items,
        `lv${clampedLevel}_storm_${extraIdx++}`,
        'mystery_bag',
        260,
        540,
        rng
      );
    }
  } else if (event === 'TURBO_WINCH') {
    tryAddOpenItem(items, `lv${clampedLevel}_turbo_tnt_${extraIdx++}`, 'tnt', 280, 440, rng);
  } else if (event === 'UNDERWATER') {
    for (let i = 0; i < 2; i++) {
      tryAddOpenItem(items, `lv${clampedLevel}_sea_d_${extraIdx++}`, 'diamond', 320, 570, rng);
    }
    tryAddOpenItem(items, `lv${clampedLevel}_sea_bag_${extraIdx++}`, 'mystery_bag', 260, 500, rng);
  } else if (event === 'TREASURE_CARNIVAL') {
    let largeIdx = 0;
    let smallIdx = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'rock_large') {
        const replacementKind: MineItemKind = largeIdx++ % 2 === 0 ? 'gold_medium' : 'diamond';
        items[i] = createMineItem(it.id, replacementKind, it.x, it.y, rng);
      } else if (it.kind === 'rock_small') {
        const replacementKind: MineItemKind = smallIdx++ % 2 === 0 ? 'gold_small' : 'mystery_bag';
        items[i] = createMineItem(it.id, replacementKind, it.x, it.y, rng);
      }
    }
    for (let i = 0; i < 2; i++) {
      tryAddOpenItem(items, `lv${clampedLevel}_carnival_d_${extraIdx++}`, 'diamond', 300, 560, rng);
    }
    items.push(
      createMineItem(`lv${clampedLevel}_carnival_pig_${extraIdx++}`, 'pig_diamond', 480, 275, rng, {
        minX: 110,
        maxX: WORLD_WIDTH - 110,
        speed: 112,
        dir: 1,
      })
    );
  }

  if (options.extraGoblinCurse) {
    const cursed = createMineItem(
      `lv${clampedLevel}_cursed_g_${extraIdx++}`,
      'goblin',
      Math.round(240 + rng() * (WORLD_WIDTH - 480)),
      305,
      rng
    );
    cursed.baseValue = 350;
    items.push(cursed);
  }

  return { items, event };
}

export function generateLevelItems(level: number, seed: number): MineItem[] {
  return generateLevelSetup(level, seed).items;
}
