import {
  HOOK_BASE_LENGTH,
  PLAYER_ANCHORS,
  SURFACE_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../shared/constants.js';
import type {
  GameState,
  MineItem,
  PlayerSlot,
  PlayerState,
  VisualEvent,
} from '../../shared/types.js';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface SoilPebble {
  x: number;
  y: number;
  r: number;
  color: string;
}

function createSoilPebbles(): SoilPebble[] {
  const pebbles: SoilPebble[] = [];
  let s = 1337;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const colors = ['rgba(45, 25, 13, 0.35)', 'rgba(130, 84, 48, 0.25)', 'rgba(205, 152, 92, 0.16)'];
  for (let i = 0; i < 85; i++) {
    pebbles.push({
      x: 28 + next() * (WORLD_WIDTH - 56),
      y: SURFACE_Y + 26 + next() * (WORLD_HEIGHT - SURFACE_Y - 46),
      r: 2 + next() * 5,
      color: colors[i % colors.length],
    });
  }
  return pebbles;
}

export class MineRenderer {
  private ctx: CanvasRenderingContext2D;
  private darkCanvas: HTMLCanvasElement;
  private darkCtx: CanvasRenderingContext2D;
  private pebbles = createSoilPebbles();
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private popups: FloatingPopup[] = [];
  private shakeTime = 0;
  private shakeIntensity = 0;
  private animTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D context unavailable');
    }
    this.ctx = context;

    this.darkCanvas = document.createElement('canvas');
    this.darkCanvas.width = WORLD_WIDTH;
    this.darkCanvas.height = WORLD_HEIGHT;
    const dCtx = this.darkCanvas.getContext('2d');
    if (!dCtx) {
      throw new Error('Offscreen 2D context unavailable');
    }
    this.darkCtx = dCtx;
  }

  resetEffects(): void {
    this.particles = [];
    this.shockwaves = [];
    this.popups = [];
    this.shakeTime = 0;
  }

  ingestEvents(events: VisualEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'ITEM_HIT':
          this.spawnSparks(ev.x, ev.y, 8, '#ffd96e');
          break;
        case 'COOP_ASSIST':
          this.spawnSparks(ev.x, ev.y, 16, '#ffe58f');
          this.popups.push({
            x: ev.x,
            y: ev.y - 18,
            text: ev.text ?? '双人合力加速!',
            color: '#ffe074',
            life: 1.35,
            maxLife: 1.35,
          });
          break;
        case 'ITEM_COLLECT':
        case 'MYSTERY_REWARD':
        case 'GOBLIN_CAUGHT': {
          const isDiamond =
            ev.itemKind === 'diamond' ||
            ev.itemKind === 'pig_diamond' ||
            ev.type === 'GOBLIN_CAUGHT';
          this.spawnSparks(ev.x, ev.y, isDiamond ? 18 : 12, isDiamond ? '#6ef0ff' : '#ffd85e');
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y,
              text: ev.text,
              color: ev.type === 'GOBLIN_CAUGHT' ? '#8fffb2' : isDiamond ? '#8df4ff' : '#ffe37a',
              life: 1.45,
              maxLife: 1.45,
            });
          }
          break;
        }
        case 'GOBLIN_STEAL':
        case 'GOBLIN_ESCAPE':
          this.spawnSparks(ev.x, ev.y, 12, '#6df0a2');
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y - 16,
              text: ev.text,
              color: ev.type === 'GOBLIN_STEAL' ? '#ff9f6e' : '#ff7b7b',
              life: 1.45,
              maxLife: 1.45,
            });
          }
          break;
        case 'CASINO_WIN':
        case 'CASINO_LOSE':
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y,
              text: ev.text,
              color: ev.type === 'CASINO_WIN' ? '#ffe074' : '#ff8b73',
              life: 1.4,
              maxLife: 1.4,
            });
          }
          break;
        case 'DOUBLE_REWARD_START':
          this.spawnSparks(WORLD_WIDTH / 2, SURFACE_Y + 60, 26, '#ffe066');
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y,
              text: ev.text,
              color: '#ffe57f',
              life: 2.0,
              maxLife: 2.0,
            });
          }
          break;
        case 'VICTORY':
          this.spawnSparks(WORLD_WIDTH / 2, WORLD_HEIGHT / 2 - 40, 42, '#ffe074');
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y,
              text: ev.text,
              color: '#ffe885',
              life: 2.5,
              maxLife: 2.5,
            });
          }
          break;
        case 'DYNAMITE_BLAST':
        case 'TNT_BLAST':
          this.spawnExplosion(ev.x, ev.y);
          this.shakeTime = 0.34;
          this.shakeIntensity = ev.type === 'TNT_BLAST' ? 9 : 6;
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y - 16,
              text: ev.text,
              color: '#ff8b73',
              life: 1.1,
              maxLife: 1.1,
            });
          }
          break;
        case 'LEVEL_CLEAR':
          this.spawnSparks(WORLD_WIDTH / 2, WORLD_HEIGHT / 2 - 40, 28, '#ffe074');
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y,
              text: ev.text,
              color: '#7ef29d',
              life: 2.0,
              maxLife: 2.0,
            });
          }
          break;
        case 'SHOP_BUY':
          if (ev.text) {
            this.popups.push({
              x: ev.x,
              y: ev.y,
              text: ev.text,
              color: '#ffd96e',
              life: 1.4,
              maxLife: 1.4,
            });
          }
          break;
        default:
          break;
      }
    }
  }

  private spawnSparks(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 60 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        size: 2.5 + Math.random() * 3.5,
        color,
      });
    }
  }

  private spawnExplosion(x: number, y: number): void {
    this.shockwaves.push({
      x,
      y,
      radius: 14,
      maxRadius: 132,
      life: 0.4,
      maxLife: 0.4,
    });
    const colors = ['#ff6238', '#ffb347', '#fff0a6', '#5e4537'];
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 240;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85,
        size: 4 + Math.random() * 6,
        color: colors[i % colors.length],
      });
    }
  }

  private updateEffects(dt: number): void {
    this.animTime += dt;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 220 * dt;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const progress = 1 - sw.life / sw.maxLife;
      sw.radius = 16 + (sw.maxRadius - 16) * progress;
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y -= 36 * dt;
    }
  }

  render(state: GameState | null, dt: number, localHighlightSlot: PlayerSlot | null): void {
    this.updateEffects(dt);
    const ctx = this.ctx;

    ctx.save();
    if (this.shakeTime > 0) {
      const decay = this.shakeTime / 0.34;
      const sx = (Math.random() * 2 - 1) * this.shakeIntensity * decay;
      const sy = (Math.random() * 2 - 1) * this.shakeIntensity * decay;
      ctx.translate(sx, sy);
    }

    if (state?.levelEvent === 'UNDERWATER') {
      this.drawUnderwaterBackdrop(ctx);
    } else if (state?.levelEvent === 'TREASURE_CARNIVAL') {
      this.drawCarnivalBackdrop(ctx);
    } else {
      this.drawBackdrop(ctx);
    }

    if (state) {
      this.drawItems(ctx, state.items);
      this.drawCoopTether(ctx, state);
      for (const player of state.players) {
        this.drawMiner(ctx, player, localHighlightSlot === player.slot);
        this.drawHook(ctx, player);
      }
      if (state.levelEvent === 'DARKNESS' && state.phase === 'PLAYING') {
        this.drawDarknessOverlay(ctx, state);
      }
      if (state.phase === 'PLAYING' && state.doubleRewardActive) {
        this.drawDoubleRewardOverlay(ctx);
      }
      if (
        state.phase === 'PLAYING' &&
        state.levelBannerTimer > 0 &&
        state.levelEvent !== 'NONE'
      ) {
        this.drawLevelEventBanner(ctx, state);
      }
    } else {
      this.drawAmbientScene(ctx);
    }

    this.drawEffects(ctx);
    ctx.restore();
  }

  private drawUnderwaterBackdrop(ctx: CanvasRenderingContext2D): void {
    // Sunlit tropical sky above dock
    const sky = ctx.createLinearGradient(0, 0, 0, SURFACE_Y);
    sky.addColorStop(0, '#102b3d');
    sky.addColorStop(0.55, '#1d5673');
    sky.addColorStop(1, '#3988a8');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WORLD_WIDTH, SURFACE_Y);

    // Distant reef islands
    ctx.fillStyle = '#153a4d';
    ctx.beginPath();
    ctx.moveTo(0, SURFACE_Y);
    ctx.lineTo(0, 82);
    ctx.quadraticCurveTo(130, 56, 260, 88);
    ctx.quadraticCurveTo(440, 68, 620, 92);
    ctx.quadraticCurveTo(800, 58, WORLD_WIDTH, 82);
    ctx.lineTo(WORLD_WIDTH, SURFACE_Y);
    ctx.closePath();
    ctx.fill();

    // Deep ocean water gradient below surface
    const sea = ctx.createLinearGradient(0, SURFACE_Y, 0, WORLD_HEIGHT);
    sea.addColorStop(0, '#1b6f8a');
    sea.addColorStop(0.35, '#134c66');
    sea.addColorStop(0.75, '#0c3046');
    sea.addColorStop(1, '#081e2e');
    ctx.fillStyle = sea;
    ctx.fillRect(0, SURFACE_Y, WORLD_WIDTH, WORLD_HEIGHT - SURFACE_Y);

    // Diagonal underwater sunbeams
    ctx.save();
    for (let i = 0; i < 4; i++) {
      const rx = 140 + i * 210 + Math.sin(this.animTime * 0.8 + i) * 14;
      const beam = ctx.createLinearGradient(rx, SURFACE_Y, rx + 70, WORLD_HEIGHT);
      beam.addColorStop(0, 'rgba(135, 240, 255, 0.16)');
      beam.addColorStop(1, 'rgba(135, 240, 255, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(rx - 28, SURFACE_Y);
      ctx.lineTo(rx + 28, SURFACE_Y);
      ctx.lineTo(rx + 120, WORLD_HEIGHT);
      ctx.lineTo(rx + 25, WORLD_HEIGHT);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Swaying seaweed fronds along seabed
    for (const sx of [62, 110, 250, 420, 595, 770, 885]) {
      const sway = Math.sin(this.animTime * 2.1 + sx * 0.05) * 8;
      ctx.strokeStyle = 'rgba(42, 148, 118, 0.55)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, WORLD_HEIGHT);
      ctx.quadraticCurveTo(sx + sway, WORLD_HEIGHT - 44, sx - sway * 0.6, WORLD_HEIGHT - 84);
      ctx.stroke();
    }

    // Rising ocean bubbles
    ctx.fillStyle = 'rgba(190, 248, 255, 0.28)';
    for (let i = 0; i < 18; i++) {
      const bx = ((i * 157 + 60) % (WORLD_WIDTH - 80)) + 40;
      const cycle = (this.animTime * (26 + (i % 5) * 8) + i * 73) % (WORLD_HEIGHT - SURFACE_Y - 20);
      const by = WORLD_HEIGHT - 12 - cycle;
      const br = 2.5 + (i % 3) * 1.6;
      ctx.beginPath();
      ctx.arc(bx + Math.sin(this.animTime * 2 + i) * 4, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wooden pontoon dock & rails
    ctx.fillStyle = '#5a3a22';
    ctx.fillRect(0, SURFACE_Y - 14, WORLD_WIDTH, 16);
    ctx.fillStyle = '#855734';
    ctx.fillRect(0, SURFACE_Y - 14, WORLD_WIDTH, 4);
    ctx.fillStyle = 'rgba(130, 240, 255, 0.55)';
    ctx.fillRect(0, SURFACE_Y, WORLD_WIDTH, 3);

    ctx.fillStyle = '#472a16';
    for (let x = 24; x < WORLD_WIDTH; x += 44) {
      ctx.fillRect(x, SURFACE_Y - 12, 16, 10);
    }
    ctx.fillStyle = '#9aa0a6';
    ctx.fillRect(0, SURFACE_Y - 10, WORLD_WIDTH, 3);
  }

  private drawCarnivalBackdrop(ctx: CanvasRenderingContext2D): void {
    // Festive dusk sky
    const sky = ctx.createLinearGradient(0, 0, 0, SURFACE_Y);
    sky.addColorStop(0, '#2c1224');
    sky.addColorStop(0.55, '#592030');
    sky.addColorStop(1, '#8c3c2a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WORLD_WIDTH, SURFACE_Y);

    // Warm crimson-gold cavern earth
    const earth = ctx.createLinearGradient(0, SURFACE_Y, 0, WORLD_HEIGHT);
    earth.addColorStop(0, '#6b3324');
    earth.addColorStop(0.35, '#4f2219');
    earth.addColorStop(0.75, '#381611');
    earth.addColorStop(1, '#240d0a');
    ctx.fillStyle = earth;
    ctx.fillRect(0, SURFACE_Y, WORLD_WIDTH, WORLD_HEIGHT - SURFACE_Y);

    for (const pebble of this.pebbles) {
      ctx.fillStyle = pebble.color;
      ctx.beginPath();
      ctx.arc(pebble.x, pebble.y, pebble.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Festive confetti sparkles underground
    const confettiColors = ['rgba(255, 224, 102, 0.32)', 'rgba(92, 230, 255, 0.28)', 'rgba(255, 130, 145, 0.28)'];
    for (let i = 0; i < 24; i++) {
      const cx = ((i * 193 + 50) % (WORLD_WIDTH - 90)) + 45;
      const cy = SURFACE_Y + 40 + ((i * 97 + 30) % (WORLD_HEIGHT - SURFACE_Y - 70));
      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 3 + i);
      ctx.fillStyle = confettiColors[i % confettiColors.length];
      ctx.beginPath();
      ctx.arc(cx, cy, 2 + pulse * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Side mine timber pillars & wooden platform deck
    ctx.fillStyle = '#472116';
    ctx.fillRect(0, SURFACE_Y, 16, WORLD_HEIGHT - SURFACE_Y);
    ctx.fillRect(WORLD_WIDTH - 16, SURFACE_Y, 16, WORLD_HEIGHT - SURFACE_Y);

    ctx.fillStyle = '#5f391e';
    ctx.fillRect(0, SURFACE_Y - 14, WORLD_WIDTH, 16);
    ctx.fillStyle = '#8b562e';
    ctx.fillRect(0, SURFACE_Y - 14, WORLD_WIDTH, 4);
    ctx.fillStyle = '#2d180b';
    ctx.fillRect(0, SURFACE_Y, WORLD_WIDTH, 4);

    ctx.fillStyle = '#472a16';
    for (let x = 24; x < WORLD_WIDTH; x += 44) {
      ctx.fillRect(x, SURFACE_Y - 12, 16, 10);
    }
    ctx.fillStyle = '#9aa0a6';
    ctx.fillRect(0, SURFACE_Y - 10, WORLD_WIDTH, 3);

    // Draped carnival string lights across sky
    const bulbColors = ['#ffd95e', '#ff6e6e', '#5ce6ff', '#6df0a2'];
    ctx.strokeStyle = 'rgba(25, 12, 15, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 16);
    ctx.quadraticCurveTo(240, 44, 480, 18);
    ctx.quadraticCurveTo(720, 44, WORLD_WIDTH, 16);
    ctx.stroke();

    for (let i = 1; i <= 11; i++) {
      const lx = (WORLD_WIDTH / 12) * i;
      const segT = (i % 6) / 6;
      const sag = Math.sin(segT * Math.PI) * 20;
      const ly = 18 + sag;
      const col = bulbColors[i % bulbColors.length];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(lx, ly + 4, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawBackdrop(ctx: CanvasRenderingContext2D): void {
    // Sunset canyon sky
    const sky = ctx.createLinearGradient(0, 0, 0, SURFACE_Y);
    sky.addColorStop(0, '#2a1c17');
    sky.addColorStop(0.55, '#59341d');
    sky.addColorStop(1, '#8c5328');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WORLD_WIDTH, SURFACE_Y);

    // Distant canyon mesa silhouettes
    ctx.fillStyle = '#3a2215';
    ctx.beginPath();
    ctx.moveTo(0, SURFACE_Y);
    ctx.lineTo(0, 74);
    ctx.lineTo(130, 52);
    ctx.lineTo(240, 82);
    ctx.lineTo(420, 64);
    ctx.lineTo(540, 88);
    ctx.lineTo(740, 48);
    ctx.lineTo(860, 76);
    ctx.lineTo(WORLD_WIDTH, 60);
    ctx.lineTo(WORLD_WIDTH, SURFACE_Y);
    ctx.closePath();
    ctx.fill();

    // Subterranean earth strata
    const earth = ctx.createLinearGradient(0, SURFACE_Y, 0, WORLD_HEIGHT);
    earth.addColorStop(0, '#6a4122');
    earth.addColorStop(0.28, '#4f2f18');
    earth.addColorStop(0.7, '#382010');
    earth.addColorStop(1, '#26150a');
    ctx.fillStyle = earth;
    ctx.fillRect(0, SURFACE_Y, WORLD_WIDTH, WORLD_HEIGHT - SURFACE_Y);

    // Curved geological bands
    ctx.fillStyle = 'rgba(28, 15, 7, 0.24)';
    ctx.beginPath();
    ctx.moveTo(0, 290);
    ctx.quadraticCurveTo(320, 255, 640, 300);
    ctx.quadraticCurveTo(820, 322, WORLD_WIDTH, 285);
    ctx.lineTo(WORLD_WIDTH, 360);
    ctx.quadraticCurveTo(600, 385, 290, 345);
    ctx.quadraticCurveTo(110, 325, 0, 355);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(18, 9, 4, 0.34)';
    ctx.beginPath();
    ctx.moveTo(0, 470);
    ctx.quadraticCurveTo(340, 445, 680, 485);
    ctx.quadraticCurveTo(840, 505, WORLD_WIDTH, 470);
    ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
    ctx.lineTo(0, WORLD_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Soil pebbles
    for (const pebble of this.pebbles) {
      ctx.fillStyle = pebble.color;
      ctx.beginPath();
      ctx.arc(pebble.x, pebble.y, pebble.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Side mine timber pillars
    ctx.fillStyle = '#3c2313';
    ctx.fillRect(0, SURFACE_Y, 16, WORLD_HEIGHT - SURFACE_Y);
    ctx.fillRect(WORLD_WIDTH - 16, SURFACE_Y, 16, WORLD_HEIGHT - SURFACE_Y);

    // Wooden platform deck at surface
    ctx.fillStyle = '#5f391e';
    ctx.fillRect(0, SURFACE_Y - 14, WORLD_WIDTH, 16);
    ctx.fillStyle = '#8b562e';
    ctx.fillRect(0, SURFACE_Y - 14, WORLD_WIDTH, 4);
    ctx.fillStyle = '#2d180b';
    ctx.fillRect(0, SURFACE_Y, WORLD_WIDTH, 4);

    // Mine cart rails & ties
    ctx.fillStyle = '#472a16';
    for (let x = 24; x < WORLD_WIDTH; x += 44) {
      ctx.fillRect(x, SURFACE_Y - 12, 16, 10);
    }
    ctx.fillStyle = '#9aa0a6';
    ctx.fillRect(0, SURFACE_Y - 10, WORLD_WIDTH, 3);

    // Hanging lanterns
    for (const lx of [140, 480, 820]) {
      const glow = ctx.createRadialGradient(lx, 54, 4, lx, 54, 68);
      glow.addColorStop(0, 'rgba(255, 208, 102, 0.42)');
      glow.addColorStop(1, 'rgba(255, 190, 80, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, 54, 68, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#2c180c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, 44);
      ctx.stroke();

      ctx.fillStyle = '#ffd66b';
      ctx.beginPath();
      ctx.arc(lx, 52, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawAmbientScene(ctx: CanvasRenderingContext2D): void {
    // Decorative preview nuggets and swinging hook when on Home/Lobby
    const demoItems: MineItem[] = [
      { id: 'd1', kind: 'gold_large', x: 185, y: 490, radius: 36, weight: 4.6, baseValue: 500, collected: false, destroyed: false, heldBy: [] },
      { id: 'd2', kind: 'diamond', x: 770, y: 520, radius: 11, weight: 0.85, baseValue: 600, collected: false, destroyed: false, heldBy: [] },
      { id: 'd3', kind: 'gold_medium', x: 760, y: 360, radius: 24, weight: 2.6, baseValue: 250, collected: false, destroyed: false, heldBy: [] },
      { id: 'd4', kind: 'tnt', x: 215, y: 345, radius: 21, weight: 1, baseValue: 0, collected: false, destroyed: false, heldBy: [] },
    ];
    this.drawItems(ctx, demoItems);

    const a1 = Math.sin(this.animTime * 1.4) * 0.9;
    const a2 = Math.sin(this.animTime * 1.4 + 2.1) * 0.9;
    this.drawDemoRig(ctx, PLAYER_ANCHORS[0].x, PLAYER_ANCHORS[0].y, a1, 0);
    this.drawDemoRig(ctx, PLAYER_ANCHORS[1].x, PLAYER_ANCHORS[1].y, a2, 1);
  }

  private drawDemoRig(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    angle: number,
    slot: PlayerSlot
  ): void {
    this.drawMinerArt(ctx, ax, ay, slot, 'IDLE', 0, false);
    const tipX = ax + Math.sin(angle) * (HOOK_BASE_LENGTH + 14);
    const tipY = ay + Math.cos(angle) * (HOOK_BASE_LENGTH + 14);
    this.drawCableAndClaw(ctx, ax, ay, tipX, tipY, angle, 'SWINGING', false, false);
  }

  private drawMiner(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    isLocalYou: boolean
  ): void {
    const winchSpin =
      player.hook.status === 'SWINGING'
        ? 0
        : (player.hook.length - HOOK_BASE_LENGTH) * 0.08;

    this.drawMinerArt(
      ctx,
      player.anchorX,
      player.anchorY,
      player.slot,
      player.expression,
      winchSpin,
      player.connected
    );

    // Compact nameplate
    ctx.save();
    ctx.font = '700 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    const label = isLocalYou ? `${player.name} (你)` : player.name;
    const w = Math.max(66, ctx.measureText(label).width + 16);
    const bx = player.anchorX - w / 2;
    const by = 8;

    ctx.fillStyle = player.slot === 0 ? 'rgba(56, 35, 16, 0.9)' : 'rgba(66, 28, 22, 0.9)';
    ctx.strokeStyle = isLocalYou ? '#ffd96e' : 'rgba(220, 175, 110, 0.55)';
    ctx.lineWidth = isLocalYou ? 2 : 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, 22, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fdf3dc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, player.anchorX, by + 11.5);
    ctx.restore();
  }

  private drawMinerArt(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    slot: PlayerSlot,
    expression: PlayerState['expression'],
    winchSpin: number,
    connected: boolean
  ): void {
    ctx.save();
    if (!connected) {
      ctx.globalAlpha = 0.45;
    }

    const isP1 = slot === 0;
    const lean = expression === 'PULLING' ? -0.1 : expression === 'HAPPY' ? 0.05 : 0;
    const bounceY = expression === 'HAPPY' ? -Math.abs(Math.sin(this.animTime * 10)) * 3 : 0;

    // Back iron cart wheels sitting on rail (SURFACE_Y - 10 = ay + 10)
    for (const wx of [ax - 22, ax + 22]) {
      ctx.fillStyle = '#4c5259';
      ctx.strokeStyle = '#1f1610';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(wx, ay + 6, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#c49354';
      ctx.beginPath();
      ctx.arc(wx, ay + 6, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Miner body & head (pivoted at cart deck so pulling leans naturally)
    ctx.save();
    ctx.translate(ax, ay - 6 + bounceY);
    ctx.rotate(lean);

    // Shirt & overalls
    ctx.fillStyle = isP1 ? '#b84232' : '#d68c29';
    ctx.strokeStyle = '#2d180a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-18, -36, 36, 32, 8);
    ctx.fill();
    ctx.stroke();

    // Denim / teal overalls bib + straps
    ctx.fillStyle = isP1 ? '#2e5178' : '#2f6b61';
    ctx.fillRect(-13, -27, 26, 23);
    ctx.strokeRect(-13, -27, 26, 23);
    ctx.fillRect(-13, -36, 5, 11);
    ctx.fillRect(8, -36, 5, 11);

    // Brass overall buttons
    ctx.fillStyle = '#ffd66b';
    ctx.beginPath();
    ctx.arc(-10.5, -24, 1.8, 0, Math.PI * 2);
    ctx.arc(10.5, -24, 1.8, 0, Math.PI * 2);
    ctx.fill();

    if (!isP1) {
      // P2 crimson neckerchief
      ctx.fillStyle = '#d94836';
      ctx.beginPath();
      ctx.moveTo(-10, -36);
      ctx.lineTo(10, -36);
      ctx.lineTo(0, -27);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Animated cranking arm or celebratory fist
    const crankX = Math.cos(winchSpin + 0.6) * 8;
    const crankY = Math.sin(winchSpin + 0.6) * 8;
    ctx.strokeStyle = '#2d180a';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (expression === 'HAPPY') {
      ctx.moveTo(15, -28);
      ctx.lineTo(25, -45);
    } else {
      ctx.moveTo(15, -26);
      ctx.lineTo(14 + crankX * 0.6, -6 + crankY * 0.6);
    }
    ctx.stroke();
    ctx.strokeStyle = isP1 ? '#b84232' : '#d68c29';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Gloved hand
    ctx.fillStyle = '#e5b869';
    ctx.strokeStyle = '#2d180a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    if (expression === 'HAPPY') {
      ctx.arc(25, -46, 4.2, 0, Math.PI * 2);
    } else {
      ctx.arc(14 + crankX * 0.6, -6 + crankY * 0.6, 4, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();

    // Head
    ctx.fillStyle = '#f2c197';
    ctx.strokeStyle = '#2d180a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -49, 15.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rosy nose
    ctx.fillStyle = '#e28f76';
    ctx.beginPath();
    ctx.arc(0, -46, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Eyes & mouth
    const blink = expression === 'IDLE' && this.animTime % 4.2 > 4.05;
    ctx.fillStyle = '#24140a';
    ctx.strokeStyle = '#24140a';
    if (expression === 'PULLING') {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-9, -52);
      ctx.lineTo(-3, -49);
      ctx.lineTo(-8, -47);
      ctx.moveTo(9, -52);
      ctx.lineTo(3, -49);
      ctx.lineTo(8, -47);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-5, -41);
      ctx.lineTo(5, -41);
      ctx.stroke();

      // Animated sweat drop
      const dropPhase = (this.animTime * 2.2) % 1;
      ctx.fillStyle = `rgba(140, 232, 255, ${1 - dropPhase})`;
      ctx.beginPath();
      ctx.arc(-15 - dropPhase * 5, -55 + dropPhase * 10, 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (expression === 'HAPPY') {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-5.5, -50, 3, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(5.5, -50, 3, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -43, 5.5, 0, Math.PI);
      ctx.stroke();
    } else if (expression === 'SHOCKED') {
      ctx.beginPath();
      ctx.arc(-5.5, -50, 2.8, 0, Math.PI * 2);
      ctx.arc(5.5, -50, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -40, 3.8, 0, Math.PI * 2);
      ctx.stroke();
    } else if (blink) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-8, -50);
      ctx.lineTo(-3, -50);
      ctx.moveTo(3, -50);
      ctx.lineTo(8, -50);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-5.5, -50, 2.1, 0, Math.PI * 2);
      ctx.arc(5.5, -50, 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-4, -42);
      ctx.quadraticCurveTo(0, -39, 4, -42);
      ctx.stroke();
    }

    if (isP1) {
      // P1 iconic bushy white prospector mustache & beard
      ctx.fillStyle = '#f5efe6';
      ctx.strokeStyle = '#5c4636';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-13, -44);
      ctx.quadraticCurveTo(-15, -33, 0, -31);
      ctx.quadraticCurveTo(15, -33, 13, -44);
      ctx.quadraticCurveTo(6, -40, 0, -43);
      ctx.quadraticCurveTo(-6, -40, -13, -44);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // P2 brown sideburns
      ctx.fillStyle = '#5e3820';
      ctx.fillRect(-15.5, -54, 4, 8);
      ctx.fillRect(11.5, -54, 4, 8);
    }

    // Miner helmet / cap (pops slightly when shocked)
    const hatOffsetY = expression === 'SHOCKED' ? -4 : 0;
    ctx.save();
    ctx.translate(0, hatOffsetY);
    if (isP1) {
      const helmGrad = ctx.createLinearGradient(0, -72, 0, -54);
      helmGrad.addColorStop(0, '#ffe47a');
      helmGrad.addColorStop(1, '#d99018');
      ctx.fillStyle = helmGrad;
      ctx.strokeStyle = '#3d220a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -54, 16.5, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-20, -55.5, 40, 5);
      ctx.strokeRect(-20, -55.5, 40, 5);

      // Glowing headlamp + soft cone
      const lampGlow = ctx.createRadialGradient(0, -63, 2, 0, -63, 18);
      lampGlow.addColorStop(0, 'rgba(255, 246, 175, 0.85)');
      lampGlow.addColorStop(1, 'rgba(255, 220, 100, 0)');
      ctx.fillStyle = lampGlow;
      ctx.beginPath();
      ctx.arc(0, -63, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff9cc';
      ctx.strokeStyle = '#4a2e10';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, -63, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      const capGrad = ctx.createLinearGradient(0, -71, 0, -54);
      capGrad.addColorStop(0, '#ff735c');
      capGrad.addColorStop(1, '#b82e1e');
      ctx.fillStyle = capGrad;
      ctx.strokeStyle = '#38100a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -54, 16.2, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-19, -55.5, 38, 5);
      ctx.strokeRect(-19, -55.5, 38, 5);

      // Resting brass goggles on cap
      ctx.fillStyle = '#6fe2ff';
      ctx.strokeStyle = '#b57f28';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-5.5, -60, 4.4, 0, Math.PI * 2);
      ctx.arc(5.5, -60, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore(); // end leaning body

    // Wooden & iron mine cart chassis in foreground
    const cartGrad = ctx.createLinearGradient(0, ay - 9, 0, ay + 6);
    cartGrad.addColorStop(0, '#8a5328');
    cartGrad.addColorStop(1, '#583115');
    ctx.fillStyle = cartGrad;
    ctx.strokeStyle = '#261307';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(ax - 33, ay - 9, 66, 15, 4);
    ctx.fill();
    ctx.stroke();

    // Iron corner brackets
    ctx.fillStyle = '#4d545c';
    ctx.fillRect(ax - 33, ay - 9, 7, 15);
    ctx.fillRect(ax + 26, ay - 9, 7, 15);

    // Spinning toothed brass winch spool
    ctx.save();
    ctx.translate(ax, ay - 1);
    ctx.rotate(winchSpin);
    ctx.fillStyle = '#b57b32';
    ctx.strokeStyle = '#2d180a';
    ctx.lineWidth = 1.8;
    for (let t = 0; t < 8; t++) {
      ctx.save();
      ctx.rotate((Math.PI * t) / 4);
      ctx.fillRect(-2.5, -13.5, 5, 4);
      ctx.restore();
    }
    ctx.fillStyle = '#e2ad5a';
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(9, 0);
    ctx.moveTo(0, -9);
    ctx.lineTo(0, 9);
    ctx.stroke();
    ctx.fillStyle = '#4c5259';
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  private drawCoopTether(ctx: CanvasRenderingContext2D, state: GameState): void {
    for (const item of state.items) {
      if (item.collected || item.destroyed || item.heldBy.length < 2) continue;
      const p0 = state.players[0];
      const p1 = state.players[1];

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 224, 110, 0.55)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(p0.anchorX, p0.anchorY);
      ctx.lineTo(item.x, item.y);
      ctx.lineTo(p1.anchorX, p1.anchorY);
      ctx.stroke();

      const pulse = 1 + Math.sin(this.animTime * 14) * 0.15;
      ctx.strokeStyle = '#fff5b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(item.x, item.y, (item.radius + 8) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawHook(ctx: CanvasRenderingContext2D, player: PlayerState): void {
    const { anchorX, anchorY, hook } = player;
    const isCarrying = hook.caughtItemId !== null;
    const isCoop = hook.assistRole === 'ASSIST';
    this.drawCableAndClaw(
      ctx,
      anchorX,
      anchorY,
      hook.tipX,
      hook.tipY,
      hook.angle,
      hook.status,
      isCarrying,
      isCoop
    );
  }

  private drawCableAndClaw(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    tipX: number,
    tipY: number,
    angle: number,
    status: PlayerState['hook']['status'],
    isCarrying: boolean,
    isCoop: boolean
  ): void {
    ctx.save();

    // Subtle aim guide while swinging
    if (status === 'SWINGING') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 226, 130, 0.28)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX + Math.sin(angle) * 76, tipY + Math.cos(angle) * 76);
      ctx.stroke();
      ctx.restore();
    }

    // Braided steel cable + co-op aura
    if (isCoop) {
      ctx.strokeStyle = 'rgba(255, 224, 110, 0.45)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
    }

    ctx.strokeStyle = '#25170d';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.strokeStyle = isCoop ? '#ffe48f' : '#c9d1d9';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Subtle chain link notches along cable
    ctx.strokeStyle = 'rgba(37, 23, 13, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([2, 8]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Heavy mechanical grappling claw
    ctx.translate(tipX, tipY);
    ctx.rotate(-angle);

    // Brass swivel ring above claw yoke
    ctx.fillStyle = '#e5a93b';
    ctx.strokeStyle = '#2b1b0f';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -8, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Dynamic prong spread
    const spread = isCarrying ? 0.26 : status === 'EXTENDING' ? 0.72 : 0.48;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * spread);

      ctx.fillStyle = '#9aa6b2';
      ctx.strokeStyle = '#23282e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -3);
      ctx.quadraticCurveTo(side * 15, 2, side * 14, 14);
      ctx.lineTo(side * 5, 21);
      ctx.lineTo(side * 7, 14);
      ctx.quadraticCurveTo(side * 9, 6, 0, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner serrated tooth + specular highlight
      ctx.strokeStyle = '#edf3f8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(side * 3, 1);
      ctx.quadraticCurveTo(side * 12, 5, side * 11, 14);
      ctx.stroke();
      ctx.restore();
    }

    // Riveted steel knuckle housing
    ctx.fillStyle = '#5a636d';
    ctx.strokeStyle = '#1f2328';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-7, -6, 14, 9, 4);
    ctx.fill();
    ctx.stroke();

    // Center brass pivot pin
    ctx.fillStyle = '#ffd66b';
    ctx.strokeStyle = '#33200e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -1.5, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawItems(ctx: CanvasRenderingContext2D, items: MineItem[]): void {
    for (const item of items) {
      if (item.collected || item.destroyed) continue;
      ctx.save();
      ctx.translate(item.x, item.y);

      switch (item.kind) {
        case 'gold_large':
        case 'gold_medium':
        case 'gold_small':
        case 'gold_mini':
          this.drawGoldNugget(ctx, item.radius);
          break;
        case 'rock_large':
        case 'rock_small':
          this.drawRock(ctx, item.radius);
          break;
        case 'diamond':
          this.drawDiamond(ctx, item.radius);
          break;
        case 'pig':
          this.drawPig(ctx, item.radius, item.patrolDir ?? 1, false);
          break;
        case 'pig_diamond':
          this.drawPig(ctx, item.radius, item.patrolDir ?? 1, true);
          break;
        case 'mystery_bag':
          this.drawMysteryBag(ctx, item.radius);
          break;
        case 'tnt':
          this.drawTntBarrel(ctx, item.radius);
          break;
        case 'goblin':
          this.drawGoblin(ctx, item);
          break;
      }

      ctx.restore();
    }
  }

  private drawGoblin(ctx: CanvasRenderingContext2D, item: MineItem): void {
    const r = item.radius;
    const dir = item.goblinDir ?? 1;
    const fleeing = item.goblinState === 'FLEEING';
    const elapsed = item.goblinFleeElapsed ?? 0;
    const hopFreq = fleeing ? 6 + Math.min(1, elapsed / 4.5) * 16 : 11;
    const hop = Math.sin(this.animTime * hopFreq) * 2.5;

    ctx.save();
    ctx.scale(dir, 1);
    ctx.translate(0, hop);

    if (fleeing && elapsed > 2.0) {
      ctx.strokeStyle = 'rgba(255, 224, 102, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 1.2, -4);
      ctx.lineTo(-r * 1.9, -4);
      ctx.moveTo(-r * 1.1, 6);
      ctx.lineTo(-r * 1.7, 6);
      ctx.stroke();
    }

    // Flapping dark cloak
    ctx.fillStyle = fleeing ? '#542038' : '#2c3d2d';
    ctx.strokeStyle = '#141a14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, -r * 0.25);
    ctx.lineTo(-r * 1.1, r * 0.72);
    ctx.lineTo(r * 0.5, r * 0.65);
    ctx.lineTo(r * 0.65, -r * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Pointed goblin ears
    ctx.fillStyle = '#53b868';
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.4);
    ctx.lineTo(-r * 1.12, -r * 0.75);
    ctx.lineTo(-r * 0.3, -r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Head
    ctx.fillStyle = '#62cf78';
    ctx.beginPath();
    ctx.arc(0, -r * 0.35, r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing mischievous eyes
    ctx.fillStyle = '#ffe552';
    ctx.beginPath();
    ctx.arc(r * 0.22, -r * 0.42, 3, 0, Math.PI * 2);
    ctx.arc(-r * 0.08, -r * 0.42, 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Loot sack on back when fleeing with stolen treasure
    if (fleeing && item.goblinLootValue && item.goblinLootValue > 0) {
      ctx.fillStyle = '#c49354';
      ctx.strokeStyle = '#4e2f16';
      ctx.beginPath();
      ctx.arc(-r * 0.55, r * 0.12, r * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(-r * 0.55, -r * 0.15);
      if (item.goblinLootKind === 'gold_large') {
        this.drawGoldNugget(ctx, 8);
      } else {
        this.drawDiamond(ctx, 8);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  private drawDarknessOverlay(ctx: CanvasRenderingContext2D, state: GameState): void {
    const dCtx = this.darkCtx;
    const isFlash = state.darknessRevealLeft > 0;
    const darknessAlpha = isFlash ? 0.18 : 0.93;

    dCtx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    dCtx.globalCompositeOperation = 'source-over';
    dCtx.fillStyle = `rgba(10, 6, 4, ${darknessAlpha})`;
    dCtx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Cut soft radial light cones
    dCtx.globalCompositeOperation = 'destination-out';
    const cutLight = (x: number, y: number, radius: number) => {
      const grad = dCtx.createRadialGradient(x, y, radius * 0.18, x, y, radius);
      grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
      grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.72)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      dCtx.fillStyle = grad;
      dCtx.beginPath();
      dCtx.arc(x, y, radius, 0, Math.PI * 2);
      dCtx.fill();
    };

    for (const player of state.players) {
      cutLight(player.anchorX, player.anchorY - 12, 145);
      const hookLightRadius = player.hook.status === 'SWINGING' ? 90 : 128;
      cutLight(player.hook.tipX, player.hook.tipY, hookLightRadius);
    }

    for (const sw of this.shockwaves) {
      cutLight(sw.x, sw.y, 220);
    }

    dCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.darkCanvas, 0, 0);

    // Subtle glints in the dark for diamonds and goblin eyes
    if (!isFlash) {
      const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(this.animTime * 4.5));
      for (const item of state.items) {
        if (item.collected || item.destroyed) continue;
        if (item.kind === 'diamond' || item.kind === 'pig_diamond') {
          ctx.fillStyle = `rgba(130, 240, 255, ${0.35 + twinkle * 0.45})`;
          ctx.beginPath();
          ctx.arc(item.x, item.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (item.kind === 'goblin') {
          ctx.fillStyle = 'rgba(255, 224, 80, 0.85)';
          ctx.beginPath();
          ctx.arc(item.x - 4, item.y - 6, 2.2, 0, Math.PI * 2);
          ctx.arc(item.x + 4, item.y - 6, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  private drawLevelEventBanner(ctx: CanvasRenderingContext2D, state: GameState): void {
    const alpha = Math.min(1, state.levelBannerTimer / 0.55);
    ctx.save();
    ctx.globalAlpha = alpha;

    const bw = 540;
    const bh = 68;
    const bx = (WORLD_WIDTH - bw) / 2;
    const by = SURFACE_Y + 24;

    ctx.fillStyle = 'rgba(38, 22, 12, 0.92)';
    ctx.strokeStyle = '#f4b942';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd96e';
    ctx.font = '900 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(state.levelEventTitle, WORLD_WIDTH / 2, by + 27);

    ctx.fillStyle = '#fdf3dc';
    ctx.font = '600 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(state.levelEventDesc, WORLD_WIDTH / 2, by + 51);

    ctx.restore();
  }

  private drawDoubleRewardOverlay(ctx: CanvasRenderingContext2D): void {
    const pulse = 0.55 + 0.45 * Math.sin(this.animTime * 8);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 215, 70, ${0.42 + pulse * 0.4})`;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, WORLD_WIDTH - 6, WORLD_HEIGHT - 6);

    const bw = 236;
    const bh = 28;
    const bx = (WORLD_WIDTH - bw) / 2;
    const by = 10;
    ctx.fillStyle = 'rgba(165, 42, 24, 0.9)';
    ctx.strokeStyle = '#ffd96e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffe98a';
    ctx.font = '900 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('最后 10 秒 · 奖励翻倍 x2', WORLD_WIDTH / 2, by + 14.5);
    ctx.restore();
  }

  private drawGoldNugget(ctx: CanvasRenderingContext2D, r: number): void {
    const grad = ctx.createRadialGradient(-r * 0.28, -r * 0.3, r * 0.12, 0, 0, r * 1.15);
    grad.addColorStop(0, '#fff29c');
    grad.addColorStop(0.5, '#f5ba34');
    grad.addColorStop(1, '#a9670d');

    ctx.fillStyle = grad;
    ctx.strokeStyle = '#5c3306';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, -r * 0.1);
    ctx.lineTo(-r * 0.55, -r * 0.84);
    ctx.lineTo(r * 0.32, -r * 0.88);
    ctx.lineTo(r * 0.96, -r * 0.25);
    ctx.lineTo(r * 0.84, r * 0.62);
    ctx.lineTo(r * 0.08, r * 0.92);
    ctx.lineTo(-r * 0.78, r * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner bevel shine
    ctx.fillStyle = 'rgba(255, 250, 210, 0.52)';
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.52);
    ctx.lineTo(r * 0.2, -r * 0.58);
    ctx.lineTo(r * 0.36, -r * 0.16);
    ctx.lineTo(-r * 0.28, -r * 0.12);
    ctx.closePath();
    ctx.fill();
  }

  private drawRock(ctx: CanvasRenderingContext2D, r: number): void {
    const grad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
    grad.addColorStop(0, '#a39d94');
    grad.addColorStop(0.6, '#756f68');
    grad.addColorStop(1, '#4a453f');

    ctx.fillStyle = grad;
    ctx.strokeStyle = '#2c2824';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, r * 0.1);
    ctx.lineTo(-r * 0.65, -r * 0.72);
    ctx.lineTo(r * 0.18, -r * 0.88);
    ctx.lineTo(r * 0.88, -r * 0.36);
    ctx.lineTo(r * 0.92, r * 0.5);
    ctx.lineTo(r * 0.15, r * 0.88);
    ctx.lineTo(-r * 0.68, r * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crack lines
    ctx.strokeStyle = 'rgba(35, 30, 26, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, -r * 0.4);
    ctx.lineTo(0, 0);
    ctx.lineTo(r * 0.35, r * 0.25);
    ctx.moveTo(0, 0);
    ctx.lineTo(-r * 0.2, r * 0.45);
    ctx.stroke();
  }

  private drawDiamond(ctx: CanvasRenderingContext2D, r: number): void {
    const s = r * 1.18;
    const grad = ctx.createLinearGradient(-s, -s, s, s);
    grad.addColorStop(0, '#e3fcff');
    grad.addColorStop(0.45, '#5ce6ff');
    grad.addColorStop(1, '#1c86b8');

    ctx.fillStyle = grad;
    ctx.strokeStyle = '#0f4c6e';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-s * 0.58, -s * 0.72);
    ctx.lineTo(s * 0.58, -s * 0.72);
    ctx.lineTo(s * 0.98, -s * 0.12);
    ctx.lineTo(0, s * 0.98);
    ctx.lineTo(-s * 0.98, -s * 0.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Facet lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-s * 0.98, -s * 0.12);
    ctx.lineTo(s * 0.98, -s * 0.12);
    ctx.moveTo(-s * 0.38, -s * 0.12);
    ctx.lineTo(0, s * 0.98);
    ctx.lineTo(s * 0.38, -s * 0.12);
    ctx.stroke();

    // Animated glint star
    const glint = 0.5 + 0.5 * Math.sin(this.animTime * 5);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.45 + glint * 0.55})`;
    ctx.beginPath();
    ctx.arc(-s * 0.35, -s * 0.45, 2.2 + glint * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawPig(
    ctx: CanvasRenderingContext2D,
    r: number,
    dir: 1 | -1,
    hasDiamond: boolean
  ): void {
    ctx.save();
    ctx.scale(dir, 1);

    const trot = Math.sin(this.animTime * 12) * 3;

    // Legs
    ctx.strokeStyle = '#6e323c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, r * 0.5);
    ctx.lineTo(-r * 0.55 - trot, r * 0.95);
    ctx.moveTo(r * 0.45, r * 0.5);
    ctx.lineTo(r * 0.5 + trot, r * 0.95);
    ctx.stroke();

    // Body
    ctx.fillStyle = '#f8a5b8';
    ctx.strokeStyle = '#733443';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.95, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ear
    ctx.fillStyle = '#f2829b';
    ctx.beginPath();
    ctx.moveTo(r * 0.3, -r * 0.55);
    ctx.lineTo(r * 0.55, -r * 1.05);
    ctx.lineTo(r * 0.78, -r * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Snout
    ctx.fillStyle = '#ffbfd0';
    ctx.beginPath();
    ctx.ellipse(r * 0.88, 2, r * 0.34, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = '#291015';
    ctx.beginPath();
    ctx.arc(r * 0.48, -r * 0.18, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Diamond carried on back
    if (hasDiamond) {
      ctx.save();
      ctx.translate(-r * 0.1, -r * 0.88);
      this.drawDiamond(ctx, 8);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawMysteryBag(ctx: CanvasRenderingContext2D, r: number): void {
    ctx.fillStyle = '#c49354';
    ctx.strokeStyle = '#4e2f16';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.75);
    ctx.lineTo(r * 0.45, -r * 0.75);
    ctx.lineTo(r * 0.25, -r * 0.38);
    ctx.quadraticCurveTo(r * 0.95, r * 0.1, r * 0.72, r * 0.88);
    ctx.lineTo(-r * 0.72, r * 0.88);
    ctx.quadraticCurveTo(-r * 0.95, r * 0.1, -r * 0.25, -r * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rope tie
    ctx.strokeStyle = '#731f16';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-r * 0.32, -r * 0.4);
    ctx.lineTo(r * 0.32, -r * 0.4);
    ctx.stroke();

    // Question mark
    ctx.fillStyle = '#fff1b5';
    ctx.font = '900 18px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, r * 0.25);
  }

  private drawTntBarrel(ctx: CanvasRenderingContext2D, r: number): void {
    const w = r * 1.65;
    const h = r * 1.9;
    ctx.fillStyle = '#cc3728';
    ctx.strokeStyle = '#3d100a';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 6);
    ctx.fill();
    ctx.stroke();

    // Iron bands
    ctx.fillStyle = '#4a4e54';
    ctx.fillRect(-w / 2, -h * 0.34, w, 5);
    ctx.fillRect(-w / 2, h * 0.22, w, 5);

    // Label plate
    ctx.fillStyle = '#f6e3ba';
    ctx.fillRect(-w * 0.36, -9, w * 0.72, 18);
    ctx.fillStyle = '#240c08';
    ctx.font = '900 11px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TNT', 0, 0.5);

    // Fuse spark
    const flicker = 3 + Math.sin(this.animTime * 22) * 1.5;
    ctx.strokeStyle = '#2d1c10';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -h / 2);
    ctx.quadraticCurveTo(6, -h / 2 - 7, 9, -h / 2 - 9);
    ctx.stroke();

    ctx.fillStyle = '#ffdf6b';
    ctx.beginPath();
    ctx.arc(9, -h / 2 - 9, flicker, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawEffects(ctx: CanvasRenderingContext2D): void {
    for (const sw of this.shockwaves) {
      const alpha = Math.max(0, sw.life / sw.maxLife);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 195, 95, ${alpha * 0.85})`;
      ctx.lineWidth = 4 * alpha;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const pop of this.popups) {
      const alpha = Math.min(1, pop.life / (pop.maxLife * 0.35));
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = '900 19px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(28, 15, 7, 0.9)';
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }
  }
}
