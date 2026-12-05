import { describe, expect, it } from 'vitest';
import {
  CASINO_MAX_SPINS_PER_SHOP,
  CASINO_SMALL_STAKE,
  HOOK_BASE_LENGTH,
  HOOK_MAX_ANGLE,
  ITEM_SPECS,
  LEVEL_DURATION_SECONDS,
  MAX_LEVELS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getLevelTarget,
} from '../shared/constants.js';
import {
  buyShopItem,
  createInitialGameState,
  enterShop,
  launchHook,
  setShopReady,
  spinCasino,
  stepGame,
  useDynamite,
} from '../shared/engine.js';
import { generateLevelItems } from '../shared/levels.js';
import type { GameState, MineItem, MineItemKind } from '../shared/types.js';

function makeCustomItem(
  id: string,
  kind: MineItemKind,
  x: number,
  y: number
): MineItem {
  const spec = ITEM_SPECS[kind];
  return {
    id,
    kind,
    x,
    y,
    radius: spec.radius,
    weight: spec.weight,
    baseValue: spec.baseValue,
    collected: false,
    destroyed: false,
    heldBy: [],
  };
}

function stepSeconds(state: GameState, seconds: number, stepDt = 1 / 60): void {
  const steps = Math.round(seconds / stepDt);
  for (let i = 0; i < steps; i++) {
    stepGame(state, stepDt);
  }
}

describe('Gold Miner Co-op Engine', () => {
  it('swings hooks within [-HOOK_MAX_ANGLE, HOOK_MAX_ANGLE] and retracts after hitting wall', () => {
    const state = createInitialGameState('P1', 'P2', 1, 42);
    state.items = []; // Empty items so hook reaches boundary
    // Keep one dummy item far away so level does not auto-finish immediately
    state.items.push(makeCustomItem('far', 'gold_mini', 800, 220));

    for (let i = 0; i < 240; i++) {
      stepGame(state, 1 / 60);
      expect(state.players[0].hook.angle).toBeLessThanOrEqual(HOOK_MAX_ANGLE + 1e-6);
      expect(state.players[0].hook.angle).toBeGreaterThanOrEqual(-HOOK_MAX_ANGLE - 1e-6);
    }

    state.players[0].hook.angle = 0;
    expect(launchHook(state, 0)).toBe(true);
    expect(state.players[0].hook.status).toBe('EXTENDING');

    // Step until it hits bottom edge and retracts back to swinging
    stepSeconds(state, 2.5);
    expect(state.players[0].hook.status).toBe('SWINGING');
    expect(state.players[0].hook.length).toBeCloseTo(HOOK_BASE_LENGTH, 2);
    expect(state.players[0].hook.tipY).toBeLessThan(WORLD_HEIGHT);
    expect(state.players[0].hook.tipX).toBeGreaterThan(0);
    expect(state.players[0].hook.tipX).toBeLessThan(WORLD_WIDTH);
  });

  it('catches gold and awards accurate score', () => {
    const state = createInitialGameState('P1', 'P2', 1, 42);
    state.items = [
      makeCustomItem('gold1', 'gold_medium', state.players[0].anchorX, 260),
      makeCustomItem('dummy', 'gold_mini', 860, 560),
    ];
    state.players[0].hook.angle = 0;
    launchHook(state, 0);

    stepSeconds(state, 2.5);
    expect(state.score).toBe(250);
    expect(state.items[0].collected).toBe(true);
    expect(state.players[0].stats.itemsCaught).toBe(1);
    expect(state.players[0].stats.valueEarned).toBe(250);
  });

  it('supports dual-hook co-op assist on heavy items with single payout and clean release', () => {
    const state = createInitialGameState('P1', 'P2', 1, 77);
    const heavyGold = makeCustomItem('big', 'gold_large', 480, 480);
    const dummy = makeCustomItem('dummy', 'gold_mini', 860, 560);
    state.items = [heavyGold, dummy];

    // Aim P1 directly at (480, 480)
    const p0 = state.players[0];
    const p1 = state.players[1];
    p0.hook.angle = Math.atan2(480 - p0.anchorX, 480 - p0.anchorY);
    launchHook(state, 0);

    // Step until P1 catches the heavy gold
    for (let i = 0; i < 120; i++) {
      stepGame(state, 1 / 60);
      if (p0.hook.caughtItemId === 'big') break;
    }
    expect(p0.hook.caughtItemId).toBe('big');
    expect(p0.hook.assistRole).toBe('PRIMARY');
    expect(heavyGold.heldBy).toEqual([0]);

    // Aim P2 directly at the current position of the heavy gold and launch
    p1.hook.angle = Math.atan2(heavyGold.x - p1.anchorX, heavyGold.y - p1.anchorY);
    launchHook(state, 1);

    let assisted = false;
    for (let i = 0; i < 180; i++) {
      stepGame(state, 1 / 60);
      if (p1.hook.assistRole === 'ASSIST') {
        assisted = true;
        break;
      }
    }
    expect(assisted).toBe(true);
    expect(heavyGold.heldBy).toEqual([0, 1]);

    // Step until collected (with heavier gold_large weight 5.2, ~2.3s under 2.15x co-op assist)
    stepSeconds(state, 3.0);
    expect(heavyGold.collected).toBe(true);
    expect(state.score).toBe(500);
    expect(p0.stats.coopAssists).toBe(1);
    expect(p1.stats.coopAssists).toBe(1);
    expect(p0.hook.status).toBe('SWINGING');
    expect(p1.hook.status).toBe('SWINGING');
    expect(p0.hook.caughtItemId).toBeNull();
    expect(p1.hook.caughtItemId).toBeNull();
  });

  it('dynamite destroys caught item and releases both hooks during dual-hook', () => {
    const state = createInitialGameState('P1', 'P2', 1, 99);
    const rock = makeCustomItem('rock1', 'rock_large', 480, 420);
    const dummy = makeCustomItem('dummy', 'gold_mini', 860, 560);
    state.items = [rock, dummy];

    const p0 = state.players[0];
    const p1 = state.players[1];
    p0.hook.angle = Math.atan2(480 - p0.anchorX, 420 - p0.anchorY);
    launchHook(state, 0);
    for (let i = 0; i < 120; i++) {
      stepGame(state, 1 / 60);
      if (p0.hook.caughtItemId === 'rock1') break;
    }

    p1.hook.angle = Math.atan2(rock.x - p1.anchorX, rock.y - p1.anchorY);
    launchHook(state, 1);
    for (let i = 0; i < 120; i++) {
      stepGame(state, 1 / 60);
      if (p1.hook.caughtItemId === 'rock1') break;
    }

    expect(state.teamDynamite).toBe(1);
    expect(useDynamite(state, 1)).toBe(true);
    expect(state.teamDynamite).toBe(0);
    expect(rock.destroyed).toBe(true);
    expect(p0.hook.caughtItemId).toBeNull();
    expect(p1.hook.caughtItemId).toBeNull();

    stepSeconds(state, 1.5);
    expect(p0.hook.status).toBe('SWINGING');
    expect(p1.hook.status).toBe('SWINGING');
  });

  it('triggers TNT chain reaction across nearby barrels and destroys adjacent rocks', () => {
    const state = createInitialGameState('P1', 'P2', 1, 123);
    const tnt1 = makeCustomItem('tnt1', 'tnt', state.players[0].anchorX, 300);
    const tnt2 = makeCustomItem('tnt2', 'tnt', state.players[0].anchorX + 95, 320);
    const nearRock = makeCustomItem('r_near', 'rock_large', state.players[0].anchorX + 185, 340);
    const farGold = makeCustomItem('g_far', 'gold_large', 850, 560);
    state.items = [tnt1, tnt2, nearRock, farGold];

    state.players[0].hook.angle = 0;
    launchHook(state, 0);
    stepSeconds(state, 1.5);

    expect(tnt1.destroyed).toBe(true);
    expect(tnt2.destroyed).toBe(true);
    expect(nearRock.destroyed).toBe(true);
    expect(farGold.destroyed).toBe(false);
  });

  it('applies shop buffs properly and advances to next level when both players are ready', () => {
    const state = createInitialGameState('P1', 'P2', 2, 555);
    state.score = 4000;
    enterShop(state);
    expect(state.phase).toBe('SHOP');

    const rockBookOffer = state.shopOffers.find((o) => o.id === 'rock_book');
    const diamondOffer = state.shopOffers.find((o) => o.id === 'diamond_polish');
    expect(rockBookOffer).toBeDefined();
    expect(diamondOffer).toBeDefined();

    expect(buyShopItem(state, 0, 'rock_book').ok).toBe(true);
    expect(buyShopItem(state, 1, 'diamond_polish').ok).toBe(true);
    expect(state.buffs.rockBook).toBe(true);
    expect(state.buffs.diamondPolish).toBe(true);

    setShopReady(state, 0);
    expect(state.phase).toBe('SHOP');
    expect(state.shopCountdown).not.toBeNull();

    setShopReady(state, 1);
    expect(state.phase).toBe('PLAYING');
    expect(state.level).toBe(3);

    // Verify rockBook (3x) and diamondPolish (1.5x) apply during Level 3
    const rock = makeCustomItem('r_test', 'rock_large', state.players[0].anchorX, 240);
    const diamond = makeCustomItem('d_test', 'diamond', state.players[1].anchorX, 240);
    const dummy = makeCustomItem('dummy', 'gold_mini', 860, 560);
    state.items = [rock, diamond, dummy];
    const scoreBefore = state.score;

    state.players[0].hook.angle = 0;
    state.players[1].hook.angle = 0;
    launchHook(state, 0);
    launchHook(state, 1);
    stepSeconds(state, 3.0);

    expect(state.score - scoreBefore).toBe(20 * 3 + 600 * 1.5);
  });

  it('generates solvable non-overlapping levels from Level 1 through Level 8', () => {
    expect(MAX_LEVELS).toBe(8);
    for (let lv = 1; lv <= MAX_LEVELS; lv++) {
      const items = generateLevelItems(lv, 2026);
      const targetDelta = getLevelTarget(lv) - getLevelTarget(lv - 1);
      let totalValue = 0;
      for (const item of items) {
        totalValue += item.kind === 'mystery_bag' ? 250 : item.baseValue;
        expect(item.x).toBeGreaterThan(40);
        expect(item.x).toBeLessThan(WORLD_WIDTH - 40);
        expect(item.y).toBeGreaterThan(180);
        expect(item.y).toBeLessThan(WORLD_HEIGHT - 20);
      }
      expect(totalValue).toBeGreaterThanOrEqual(targetDelta * 1.8);
    }
  });

  it('transitions to VICTORY when clearing Level 8', () => {
    const state = createInitialGameState('P1', 'P2', MAX_LEVELS, 321, 'NONE');
    state.score = state.targetScore + 100;
    state.items = [makeCustomItem('last_gold', 'gold_mini', state.players[0].anchorX, 210)];
    state.players[0].hook.angle = 0;
    launchHook(state, 0);
    stepSeconds(state, 2.0);

    expect(state.phase).toBe('VICTORY');
    expect(state.events.some((ev) => ev.type === 'VICTORY')).toBe(true);
  });

  it('runs Goblin AI: steals, reverses direction, starts slow then accelerates away, and returns full loot if caught', () => {
    // 1. Test steal -> direction flip -> slow start -> accelerating escape
    const stateEscape = createInitialGameState('P1', 'P2', 2, 100, 'GOBLIN_RAID');
    const target = makeCustomItem('d_esc', 'diamond', 560, 320);
    const thief: MineItem = {
      ...makeCustomItem('g_esc', 'goblin', 500, 320),
      goblinState: 'HUNTING',
      goblinDir: 1,
      goblinLootValue: 0,
      goblinLootKind: null,
      goblinFleeElapsed: 0,
    };
    stateEscape.items = [target, thief, makeCustomItem('dummy0', 'gold_mini', 860, 560)];

    for (let i = 0; i < 120; i++) {
      stepGame(stateEscape, 1 / 60);
      if (thief.goblinState === 'FLEEING') break;
    }
    expect(target.destroyed).toBe(true);
    expect(thief.goblinState).toBe('FLEEING');
    // Approached rightward (+1), so on steal it reverses to leftward (-1)
    expect(thief.goblinDir).toBe(-1);

    const xAfterSteal = thief.x;
    stepSeconds(stateEscape, 0.5);
    const earlyDelta = Math.abs(thief.x - xAfterSteal);
    expect(earlyDelta).toBeLessThan(18); // Slow start (~24-28 px/s -> ~12-13px in 0.5s)

    stepSeconds(stateEscape, 3.5);
    const xAt4s = thief.x;
    stepSeconds(stateEscape, 0.5);
    const lateDelta = Math.abs(thief.x - xAt4s);
    expect(lateDelta).toBeGreaterThan(55); // Accelerated speed (>110 px/s -> >55px in 0.5s)

    // Step until it reaches left edge and escapes
    stepSeconds(stateEscape, 4.0);
    expect(thief.destroyed).toBe(true);
    expect(stateEscape.events.some((ev) => ev.type === 'GOBLIN_ESCAPE')).toBe(true);

    // 2. Test catching fleeing goblin returns bounty + stolen diamond
    const stateCatch = createInitialGameState('P1', 'P2', 2, 101, 'GOBLIN_RAID');
    const diamond = makeCustomItem('d_target', 'diamond', 440, 320);
    const goblin: MineItem = {
      ...makeCustomItem('g_thief', 'goblin', 380, 320),
      goblinState: 'HUNTING',
      goblinDir: 1,
      goblinLootValue: 0,
      goblinLootKind: null,
      goblinFleeElapsed: 0,
    };
    const dummy = makeCustomItem('dummy', 'gold_mini', 860, 560);
    stateCatch.items = [diamond, goblin, dummy];

    for (let i = 0; i < 120; i++) {
      stepGame(stateCatch, 1 / 60);
      if (goblin.goblinState === 'FLEEING') break;
    }

    const p0 = stateCatch.players[0];
    const leadX = goblin.x + (goblin.goblinDir ?? -1) * 14;
    p0.hook.angle = Math.atan2(leadX - p0.anchorX, goblin.y - p0.anchorY);
    launchHook(stateCatch, 0);
    const scoreBefore = stateCatch.score;
    stepSeconds(stateCatch, 2.5);

    expect(goblin.collected).toBe(true);
    expect(p0.stats.goblinsCaught).toBe(1);
    expect(stateCatch.score - scoreBefore).toBe(260 + 600);
  });

  it('cycles DARKNESS flash reveal and darkness periods cleanly', () => {
    const state = createInitialGameState('P1', 'P2', 2, 202, 'DARKNESS');
    expect(state.levelEvent).toBe('DARKNESS');
    expect(state.darknessRevealLeft).toBeGreaterThan(0);

    stepSeconds(state, 2.5);
    expect(state.darknessRevealLeft).toBe(0);
    expect(state.darknessFlashTimer).toBeGreaterThan(0);

    stepSeconds(state, 9.2);
    expect(state.darknessRevealLeft).toBeGreaterThan(0);
  });

  it('enforces Underground Casino stakes, spin limits, and updates lastCasinoResult', () => {
    const state = createInitialGameState('P1', 'P2', 1, 808, 'NONE');
    state.score = 400;
    enterShop(state);
    expect(state.casinoSpinsLeft).toBe(CASINO_MAX_SPINS_PER_SHOP);

    const spin1 = spinCasino(state, 0, 'SMALL');
    expect(spin1.ok).toBe(true);
    expect(spin1.result).toBeDefined();
    expect(state.casinoSpinsLeft).toBe(1);
    expect(state.lastCasinoResult?.stake).toBe(CASINO_SMALL_STAKE);

    // Test insufficient funds rejection
    state.score = 50;
    const tooPoor = spinCasino(state, 1, 'SMALL');
    expect(tooPoor.ok).toBe(false);

    // Restore funds and finish remaining spin, then verify 3rd spin is blocked
    state.score = 1000;
    const spin2 = spinCasino(state, 1, 'BIG');
    expect(spin2.ok).toBe(true);
    expect(state.casinoSpinsLeft).toBe(0);

    const spin3 = spinCasino(state, 0, 'SMALL');
    expect(spin3.ok).toBe(false);
  });

  it('sets 45-second level timer, slows rock pull noticeably, and picks foreground item in swept collision', () => {
    const state = createInitialGameState('P1', 'P2', 1, 909, 'NONE');
    expect(LEVEL_DURATION_SECONDS).toBe(45);
    expect(state.timeLeft).toBe(45);

    // Swept collision: gold_mini in front of rock_large along straight downward ray
    const frontMini = makeCustomItem('front_mini', 'gold_mini', state.players[0].anchorX, 240);
    const backRock = makeCustomItem('back_rock', 'rock_large', state.players[0].anchorX, 340);
    // Separate heavy rock for P2 to verify slower pull speed
    const slowRock = makeCustomItem('slow_rock', 'rock_large', state.players[1].anchorX, 320);
    const dummy = makeCustomItem('dummy', 'gold_mini', 880, 580);
    state.items = [backRock, frontMini, slowRock, dummy];

    state.players[0].hook.angle = 0;
    state.players[1].hook.angle = 0;
    launchHook(state, 0);
    launchHook(state, 1);

    // Step 1.5s: P0 collects foreground gold_mini; P1 is still slowly dragging slow_rock
    stepSeconds(state, 1.5);
    expect(frontMini.collected).toBe(true);
    expect(backRock.collected).toBe(false);
    expect(slowRock.collected).toBe(false);
    expect(state.players[1].hook.caughtItemId).toBe('slow_rock');

    // Finish pulling slow_rock (at ~50 px/s over ~180px, takes ~3.6s total retract)
    stepSeconds(state, 3.5);
    expect(slowRock.collected).toBe(true);
  });

  it('supports UNDERWATER buoyancy, TREASURE_CARNIVAL conversion, and final 10s double reward', () => {
    // 1. UNDERWATER pulls heavy rock faster than classic mode
    const uw = createInitialGameState('P1', 'P2', 3, 404, 'UNDERWATER');
    const uwRock = makeCustomItem('uw_r', 'rock_large', uw.players[0].anchorX, 270);
    uw.items = [uwRock, makeCustomItem('d1', 'gold_mini', 860, 560)];
    uw.players[0].hook.angle = 0;
    launchHook(uw, 0);
    stepSeconds(uw, 2.6);
    expect(uwRock.collected).toBe(true);

    // 2. TREASURE_CARNIVAL replaces all rocks and adds +20% bonus
    const carn = createInitialGameState('P1', 'P2', 4, 505, 'TREASURE_CARNIVAL');
    expect(carn.items.some((it) => it.kind === 'rock_large' || it.kind === 'rock_small')).toBe(false);
    const carnGold = makeCustomItem('cg', 'gold_medium', carn.players[0].anchorX, 235);
    carn.items = [carnGold, makeCustomItem('d2', 'gold_mini', 860, 560)];
    const carnBefore = carn.score;
    carn.players[0].hook.angle = 0;
    launchHook(carn, 0);
    stepSeconds(carn, 2.5);
    expect(carn.score - carnBefore).toBe(250 * 1.2); // 300

    // 3. Final 10 seconds activates x2 reward and doubles collected value
    const dbl = createInitialGameState('P1', 'P2', 1, 606, 'NONE');
    dbl.timeLeft = 10.2;
    const med = makeCustomItem('g_dbl', 'gold_medium', dbl.players[0].anchorX, 225);
    dbl.items = [med, makeCustomItem('d3', 'gold_mini', 860, 560)];
    stepSeconds(dbl, 0.4); // timeLeft drops to ~9.8s
    expect(dbl.doubleRewardActive).toBe(true);
    expect(dbl.events.some((ev) => ev.type === 'DOUBLE_REWARD_START')).toBe(true);

    dbl.players[0].hook.angle = 0;
    launchHook(dbl, 0);
    stepSeconds(dbl, 2.5);
    expect(med.collected).toBe(true);
    expect(dbl.score).toBe(500); // 250 * 2
  });
});
