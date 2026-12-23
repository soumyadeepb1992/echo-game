import Phaser from 'phaser';
import { TICK_MS } from '../../sim/fixedTimestep';
import type { TileGrid } from '../../sim/grid';
import type { CreatureKind, ParsedLevel } from '../../sim/level';
import { computeReveal, type RevealPiece } from '../../sim/reveal';
import type { LitFeature, SimEvent, StoneFlight } from '../../sim/simulation';
import { TUNING } from '../../sim/tuning';
import type { Vec2 } from '../../sim/vec';
import type { WallMaterial, WallSegment } from '../../sim/walls';
import { COLORS } from '../ui/theme';
import { FutureLook, type Look } from './FutureLook';
import { TEX } from './textures';

/** Timings for the wall reveal (spec 3.2, 7). */
const FLASH_MS = 160;
const FADE_MS = 2500;
const MEMORY_MS = 8000;
const MEMORY_ALPHA = 0.22;
const RIPPLE_MS = 750;
const GHOST_MS = 1700;
/** Creature footsteps further than this from the player are not drawn. */
const CREATURE_RIPPLE_RANGE = 9;
/** How long after the ring passes a wall stays at full brightness on the first ping. */
const FIRST_FLASH_MS = 420;
/** You can make out objects this close to you without a ping. */
const FEEL_RANGE = 1.3;
/** Fireflies glow faintly within this range. */
const FIREFLY_RANGE = 3;

const MATERIAL_COLOR: Readonly<Record<WallMaterial, number>> = {
  rock: COLORS.cyan,
  crystal: 0xd9bcff,
  door: 0xff9a3c,
};
const WATER = 0x3aa0ff;
const MOSS = 0x6dff9a;
const STONE = 0xdfe8ee;
const FIREFLY = 0xd9ff6a;
const BEACON = 0x5ef0d0;
const BREATH = 0xc0508f;

/** Fake pieces (from a Mimic) get keys and wall ids far away from real ones. */
const FAKE_KEY = 2 ** 40;
const FAKE_WALL = 2 ** 28;

interface WallMemory {
  readonly piece: RevealPiece;
  /** Id of the Mimic that faked this piece, or -1. */
  readonly fake: number;
  revealAt: number;
  pendingAt: number | null;
  /** 0..1 extra glow for the first, choreographed ping. */
  boost: number;
  pendingBoost: number;
}

interface FeatureMemory {
  readonly f: LitFeature;
  revealAt: number;
}

interface WallStroke {
  readonly key: number;
  readonly wall: number;
  readonly color: number;
  readonly ax: number;
  readonly ay: number;
  bx: number;
  by: number;
  readonly alpha: number;
  readonly core: number;
  readonly glow: number;
  readonly hot: number;
}

interface Ring {
  readonly x: number;
  readonly y: number;
  readonly maxRadius: number;
  readonly charge: number;
  readonly born: number;
  readonly first: boolean;
  readonly color: number;
}

type RippleKind = 'player' | 'creature' | 'water' | 'breath' | 'call' | 'stone';

interface Ripple {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly kind: RippleKind;
  readonly alerted: boolean;
  readonly born: number;
  readonly ms: number;
}

interface Ghost {
  readonly x: number;
  readonly y: number;
  readonly kind: CreatureKind;
  readonly born: number;
  readonly glow: Phaser.GameObjects.Image;
}

interface Flight {
  readonly s: StoneFlight;
  readonly born: number;
  readonly ms: number;
}

interface Spark {
  readonly x: number;
  readonly y: number;
  readonly born: number;
  readonly color: number;
}

/** What the renderer needs from the simulation each frame. */
export interface DrawState {
  readonly player: Vec2;
  readonly hidden: boolean;
  readonly charge: number | null;
  readonly checkpoint: number;
  readonly flood: number | null;
  readonly itemPresent: (id: number) => boolean;
  readonly leverPulled: (index: number) => boolean;
  readonly lockOpen: (tx: number, ty: number) => boolean;
  /** Where an aimed stone would land, or null. */
  readonly aim: Vec2 | null;
}

const ease = (k: number): number => 1 - (1 - k) * (1 - k);

/**
 * Draws the world in the "Neon Sonar" style (spec 7). World units are tiles; `tile` is CSS pixels
 * per tile. Light is drawn with additive blending, so overlapping glows brighten like real light.
 */
export class WorldRenderer {
  /** Glow layer: lines drawn here are blurred into a soft halo (WebGL), see `softGlow`. */
  private readonly glow: Phaser.GameObjects.Graphics;
  private readonly walls: Phaser.GameObjects.Graphics;
  private readonly split: Phaser.GameObjects.Graphics;
  private readonly fx: Phaser.GameObjects.Graphics;
  private readonly entities: Phaser.GameObjects.Graphics;
  private readonly exitGlow: Phaser.GameObjects.Image;
  private readonly aura: Phaser.GameObjects.Image;
  private readonly burst: Phaser.GameObjects.Image;
  private readonly beaconGlows: Phaser.GameObjects.Image[] = [];
  private readonly memory = new Map<number, WallMemory>();
  private readonly features = new Map<string, FeatureMemory>();
  /** Walls lit softly by glow moss, all the time. */
  private readonly mossLight: RevealPiece[];
  private rings: Ring[] = [];
  private ripples: Ripple[] = [];
  private ghosts: Ghost[] = [];
  private flights: Flight[] = [];
  private sparks: Spark[] = [];
  private burstBorn = -Infinity;
  private burstStrength = 0;
  /** Pieces remembered and lines drawn last frame (capture-mode diagnostics). */
  stats = { pieces: 0, runs: 0 };
  /** Chromatic split in CSS px (heartbeat, catch); 0 = off. */
  aberration = 0;
  /** "Calmer effects" (reduce flashing & motion): no wall flicker, softer white flashes. */
  calm = false;
  /** False hides the future look's reticle round the player (the start screen's hidden diver). */
  reticle = true;
  /** The holographic look's extras, or null in the classic look. */
  private readonly future: FutureLook | null;

  /**
   * With WebGL the glow is a real blur of the glow layer; without it (or on a slow phone) the
   * glow falls back to a few wide, faint strokes.
   */
  private softGlow: boolean;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Container,
    private readonly tile: number,
    private readonly level: ParsedLevel,
    grid: TileGrid,
    walls: readonly WallSegment[],
    renderScale: number,
    look: Look = 'future',
  ) {
    const add = Phaser.BlendModes.ADD;
    const exit = level.exit;
    this.exitGlow = this.glowImage(exit.x * tile, exit.y * tile, COLORS.gold);
    for (const [mx, my] of level.moss) {
      this.glowImage((mx + 0.5) * tile, (my + 0.5) * tile, MOSS)
        .setScale(this.glowScale(2.6))
        .setAlpha(0.5);
    }
    for (const [cx, cy] of level.checkpoints) {
      this.beaconGlows.push(
        this.glowImage((cx + 0.5) * tile, (cy + 0.5) * tile, BEACON).setScale(this.glowScale(1.6)),
      );
    }
    this.mossLight = level.moss.flatMap(([mx, my]) =>
      computeReveal(grid, walls, mx + 0.5, my + 0.5, 1.9),
    );
    this.glow = scene.add.graphics().setBlendMode(add);
    this.softGlow = scene.renderer.type === Phaser.WEBGL;
    if (this.softGlow) {
      this.glow.enableFilters();
      // Blur radius ≈ x · steps · strength · 3.2 device px (medium quality): about 8 CSS px.
      this.glow.filters?.internal.addBlur(1, 1, 1, 0.65 * renderScale, 0xffffff, 4);
    }
    this.split = scene.add.graphics().setBlendMode(add);
    this.walls = scene.add.graphics().setBlendMode(add);
    this.fx = scene.add.graphics().setBlendMode(add);
    layer.add([this.glow, this.split, this.walls, this.fx]);
    this.aura = this.glowImage(0, 0, COLORS.amber);
    this.burst = this.glowImage(0, 0, COLORS.ringCore).setAlpha(0);
    this.entities = scene.add.graphics();
    layer.add(this.entities);
    this.future = look === 'future' ? new FutureLook(scene, layer, tile, grid) : null;
  }

  private glowImage(x: number, y: number, tint: number): Phaser.GameObjects.Image {
    const img = this.scene.add
      .image(x, y, TEX.glow)
      .setTint(tint)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.layer.add(img);
    return img;
  }

  /** Phone too slow for the blur: use the cheap stroked glow instead. */
  disableSoftGlow(): void {
    if (!this.softGlow) return;
    this.softGlow = false;
    this.glow.setRenderFilters(false);
  }

  get hasSoftGlow(): boolean {
    return this.softGlow;
  }

  /** Scale for the glow texture so that it is `diameterTiles` wide. */
  private glowScale(diameterTiles: number): number {
    return (diameterTiles * this.tile) / 128;
  }

  private remember(
    pieces: readonly RevealPiece[],
    now: number,
    boost: number,
    fake = -1,
    speed = TUNING.pulse.ringSpeed / 1000,
  ): void {
    for (const p of pieces) {
      const at = now + p.dist / speed;
      const piece =
        fake < 0
          ? p
          : { ...p, key: -FAKE_KEY * (fake + 1) + p.key, wall: -FAKE_WALL * (fake + 1) + p.wall };
      const m = this.memory.get(piece.key);
      if (!m) {
        this.memory.set(piece.key, {
          piece,
          fake,
          revealAt: at,
          pendingAt: null,
          boost,
          pendingBoost: 0,
        });
      } else {
        m.pendingAt = at;
        m.pendingBoost = boost;
      }
    }
  }

  private ripple(
    x: number,
    y: number,
    radius: number,
    kind: RippleKind,
    now: number,
    alerted = false,
    ms = RIPPLE_MS,
  ): void {
    this.ripples.push({ x, y, radius, kind, alerted, born: now, ms });
  }

  handle(e: SimEvent, now: number, player: Vec2, firstPing = false): void {
    const near = (x: number, y: number, r = CREATURE_RIPPLE_RANGE): boolean =>
      Math.hypot(x - player.x, y - player.y) <= r;
    switch (e.type) {
      case 'ping': {
        this.remember(e.pieces, now, firstPing ? 1 : 0.35 * e.charge);
        this.future?.onPing(e.x, e.y, e.revealRadius, now);
        const speed = TUNING.pulse.ringSpeed / 1000;
        for (const f of e.features) {
          const key = `${f.kind}:${f.tx},${f.ty}`;
          this.features.set(key, { f, revealAt: now + f.dist / speed });
        }
        this.rings.push({
          x: e.x,
          y: e.y,
          maxRadius: e.revealRadius,
          charge: e.charge,
          born: now,
          first: firstPing,
          color: COLORS.cyan,
        });
        this.burstBorn = now;
        this.burstStrength = firstPing ? 1.4 : 0.6 + 0.6 * e.charge;
        this.burst.setPosition(e.x * this.tile, e.y * this.tile);
        break;
      }
      case 'fake-ping':
        // Looks like a ping (that is the lie), with a slightly greener ring for sharp eyes.
        this.remember(e.pieces, now, 0, e.creatureId);
        this.rings.push({
          x: e.x,
          y: e.y,
          maxRadius: TUNING.creatures.mimic.fakeReveal,
          charge: 0,
          born: now,
          first: false,
          color: 0x2de2b0,
        });
        break;
      case 'footstep':
        if (e.who === 'creature') {
          if (!near(e.x, e.y)) break;
          this.ripple(e.x, e.y, e.radius, e.water ? 'water' : 'creature', now, e.alerted);
        } else {
          this.ripple(e.x, e.y, e.radius, e.water ? 'water' : 'player', now);
        }
        break;
      case 'creature-breath':
        if (near(e.x, e.y)) this.ripple(e.x, e.y, 1.3, 'breath', now, false, 1500);
        break;
      case 'mimic-call':
        if (near(e.x, e.y, 14)) this.ripple(e.x, e.y, 1.6, 'call', now, false, 1400);
        break;
      case 'creature-revealed': {
        const glow = this.glowImage(e.x * this.tile, e.y * this.tile, COLORS.red);
        glow.setScale(this.glowScale(2.2));
        this.ghosts.push({ x: e.x, y: e.y, kind: e.kind, born: now, glow });
        if (e.kind === 'mimic') {
          // Exposed: its fake walls vanish.
          for (const [key, m] of this.memory) if (m.fake === e.creatureId) this.memory.delete(key);
        }
        break;
      }
      case 'stone-thrown':
        this.flights.push({
          s: e.flight,
          born: now,
          ms: (e.flight.landTick - e.flight.startTick) * TICK_MS,
        });
        break;
      case 'stone-landed':
        this.flights = this.flights.filter((f) => f.s.id !== e.id);
        this.remember(e.pieces, now, 0.15, -1, 0.008);
        this.ripple(e.x, e.y, TUNING.stone.reveal, 'stone', now, false, 650);
        this.ripple(e.x, e.y, e.noiseRadius, 'stone', now, true, 1100);
        break;
      case 'pickup':
        this.features.delete(`${e.kind}:${Math.floor(e.x)},${Math.floor(e.y)}`);
        this.sparks.push({
          x: e.x,
          y: e.y,
          born: now,
          color: e.kind === 'firefly' ? FIREFLY : STONE,
        });
        break;
      case 'lever':
        this.features.delete(`lever:${Math.floor(e.x)},${Math.floor(e.y)}`);
        this.sparks.push({ x: e.x, y: e.y, born: now, color: MATERIAL_COLOR.door });
        this.ripple(e.x, e.y, TUNING.noise.lever, 'stone', now, true, 1100);
        break;
      case 'doors-changed':
        for (const [tx, ty] of e.opened) {
          this.features.delete(`lock:${tx},${ty}`);
          for (const [key, m] of this.memory) {
            const p = m.piece;
            if (p.material !== 'door') continue;
            const mx = (p.ax + p.bx) / 2;
            const my = (p.ay + p.by) / 2;
            if (mx >= tx - 0.01 && mx <= tx + 1.01 && my >= ty - 0.01 && my <= ty + 1.01)
              this.memory.delete(key);
          }
          this.sparks.push({ x: tx + 0.5, y: ty + 0.5, born: now, color: MATERIAL_COLOR.door });
        }
        break;
      case 'checkpoint':
        this.sparks.push({ x: e.x, y: e.y, born: now, color: BEACON });
        break;
      default:
        break;
    }
  }

  /** The exit's call: a gold ripple in time with its bell (the Mimic copies both). */
  exitCall(now: number): void {
    this.ripple(this.level.exit.x, this.level.exit.y, 1.6, 'call', now, false, 1400);
  }

  /** After a catch: clear the effects but keep the remembered walls. */
  resetEffects(): void {
    this.rings = [];
    this.ripples = [];
    for (const gh of this.ghosts) gh.glow.destroy();
    this.ghosts = [];
    this.flights = [];
    this.burstBorn = -Infinity;
    this.future?.reset();
  }

  draw(now: number, s: DrawState): void {
    this.future?.draw(now, s.player, s.hidden, this.calm, this.reticle);
    this.drawWalls(now);
    this.drawFx(now, s);
    this.drawEntities(now, s);
  }

  private drawWalls(now: number): void {
    const t = this.tile;
    const strokes: WallStroke[] = [];
    for (const [key, m] of this.memory) {
      if (m.pendingAt !== null && now >= m.pendingAt) {
        m.revealAt = m.pendingAt;
        m.boost = m.pendingBoost;
        m.pendingAt = null;
      }
      const age = now - m.revealAt;
      if (age < 0) continue;
      if (age > MEMORY_MS && m.pendingAt === null) {
        this.memory.delete(key);
        continue;
      }
      const p = m.piece;
      const wall = p.wall;
      const flashMs = FLASH_MS + (FIRST_FLASH_MS - FLASH_MS) * Math.min(1, m.boost);
      let alpha: number;
      let core: number;
      let glow: number;
      let hot = 0;
      if (age < flashMs) {
        alpha = 1;
        core = 2.4 + 0.6 * m.boost;
        glow = 9 + 5 * m.boost;
        hot = (1 - age / flashMs) * (this.calm ? 0.4 : 1);
      } else if (age < FADE_MS) {
        const k = (age - flashMs) / (FADE_MS - flashMs);
        alpha = 1 - (1 - MEMORY_ALPHA) * ease(k);
        core = 2 - 0.7 * k;
        glow = 8 - 5 * k;
        // A slight flicker while fading (spec 7), different for each wall.
        if (!this.calm) alpha *= 0.88 + 0.12 * Math.sin(now * 0.021 + wall * 1.7);
      } else {
        const k = (age - FADE_MS) / (MEMORY_MS - FADE_MS);
        alpha = MEMORY_ALPHA * (1 - k);
        core = 1.3;
        glow = 0;
      }
      strokes.push({
        key,
        wall,
        color: MATERIAL_COLOR[p.material],
        ax: p.ax * t,
        ay: p.ay * t,
        bx: p.bx * t,
        by: p.by * t,
        // Quantised so that neighbouring pieces in the same state merge into one line.
        alpha: Math.round(alpha * 40) / 40,
        core: Math.round(core * 4) / 4,
        glow: Math.round(glow),
        hot: Math.round(hot * 10) / 10,
      });
    }
    // Merge neighbouring pieces of the same wall: fewer draw calls and no seams between pieces.
    strokes.sort((a, b) => a.key - b.key);
    const runs: WallStroke[] = [];
    for (const s of strokes) {
      const last = runs[runs.length - 1];
      if (
        last &&
        last.wall === s.wall &&
        last.alpha === s.alpha &&
        last.core === s.core &&
        last.glow === s.glow &&
        last.hot === s.hot &&
        Math.abs(last.bx - s.ax) < 0.01 &&
        Math.abs(last.by - s.ay) < 0.01
      ) {
        last.bx = s.bx;
        last.by = s.by;
      } else {
        runs.push({ ...s });
      }
    }

    this.stats = { pieces: this.memory.size, runs: runs.length };
    const g = this.walls;
    const gl = this.glow;
    const sp = this.split;
    const ab = this.aberration;
    g.clear();
    gl.clear();
    sp.clear();

    // Glow moss lights the rock right next to it, always (spec 5).
    for (const p of this.mossLight) {
      const fall = Math.max(0, 1 - p.dist / 1.9);
      const flicker = 0.85 + 0.15 * Math.sin(now / 900 + p.key * 0.37);
      g.lineStyle(1.6, MOSS, 0.55 * fall * flicker);
      g.lineBetween(p.ax * t, p.ay * t, p.bx * t, p.by * t);
    }

    for (const r of runs) {
      if (r.glow > 0) {
        const ga = r.alpha * (1 + 0.8 * r.hot);
        if (this.softGlow) {
          // Blurred by the filter into a smooth halo.
          gl.lineStyle(r.glow * 0.8, r.color, Math.min(1, ga));
          gl.lineBetween(r.ax, r.ay, r.bx, r.by);
        } else {
          g.lineStyle(r.glow * 1.5, r.color, ga * 0.05);
          g.lineBetween(r.ax, r.ay, r.bx, r.by);
          g.lineStyle(r.glow * 0.7, r.color, ga * 0.1);
          g.lineBetween(r.ax, r.ay, r.bx, r.by);
        }
      }
      g.lineStyle(
        r.core,
        r.hot > 0 && r.color === COLORS.cyan ? COLORS.ringCore : r.color,
        r.alpha,
      );
      g.lineBetween(r.ax, r.ay, r.bx, r.by);
      this.future?.decorateWall(
        g,
        r.ax,
        r.ay,
        r.bx,
        r.by,
        r.alpha,
        r.color,
        r.wall,
        now,
        this.calm,
      );
      if (r.hot > 0.3) {
        g.lineStyle(1, 0xffffff, r.hot);
        g.lineBetween(r.ax, r.ay, r.bx, r.by);
      }
      if (ab > 0.2) {
        sp.lineStyle(r.core + 0.5, 0xff1e46, r.alpha * 0.7);
        sp.lineBetween(r.ax - ab, r.ay, r.bx - ab, r.by);
        sp.lineStyle(r.core + 0.5, 0x2a5cff, r.alpha * 0.7);
        sp.lineBetween(r.ax + ab, r.ay + ab * 0.3, r.bx + ab, r.by + ab * 0.3);
      }
    }
  }

  private drawFx(now: number, s: DrawState): void {
    const g = this.fx;
    const t = this.tile;
    g.clear();
    const speed = TUNING.pulse.ringSpeed / 1000;

    // Flash at the origin of the latest ping.
    const bk = (now - this.burstBorn) / 450;
    if (bk >= 0 && bk < 1) {
      this.burst.setAlpha((1 - bk) * (1 - bk) * Math.min(1, this.burstStrength));
      this.burst.setScale(this.glowScale(1.5 + 3.5 * this.burstStrength * ease(bk)));
    } else {
      this.burst.setAlpha(0);
    }

    this.rings = this.rings.filter((ring) => this.drawRing(g, ring, now, speed));

    this.ripples = this.ripples.filter((rp) => {
      const k = (now - rp.born) / rp.ms;
      if (k >= 1) return false;
      const r = Math.max(1, (0.15 + (rp.radius - 0.15) * ease(k)) * t);
      const fade = (1 - k) * (1 - k);
      const x = rp.x * t;
      const y = rp.y * t;
      switch (rp.kind) {
        case 'player':
          g.lineStyle(1.3, 0xd8f6ff, 0.4 * fade);
          g.strokeCircle(x, y, r);
          break;
        case 'water':
          // Splashes: a double ring in water blue.
          g.lineStyle(2, WATER, 0.6 * fade);
          g.strokeCircle(x, y, r);
          g.lineStyle(1.2, WATER, 0.35 * fade);
          g.strokeCircle(x, y, r * 0.6);
          break;
        case 'breath':
          g.lineStyle(4, BREATH, 0.12 * Math.sin(Math.PI * k));
          g.strokeCircle(x, y, r);
          g.lineStyle(1.2, BREATH, 0.45 * Math.sin(Math.PI * k));
          g.strokeCircle(x, y, r);
          break;
        case 'call':
          g.lineStyle(1.4, COLORS.gold, 0.5 * fade);
          g.strokeCircle(x, y, r);
          break;
        case 'stone':
          g.lineStyle(rp.alerted ? 1 : 2, STONE, (rp.alerted ? 0.25 : 0.7) * fade);
          g.strokeCircle(x, y, r);
          break;
        case 'creature':
          g.lineStyle(rp.alerted ? 5 : 3.5, COLORS.red, (rp.alerted ? 0.2 : 0.12) * fade);
          g.strokeCircle(x, y, r);
          g.lineStyle(rp.alerted ? 1.8 : 1.2, COLORS.red, (rp.alerted ? 0.95 : 0.65) * fade);
          g.strokeCircle(x, y, r);
          break;
      }
      return true;
    });

    // Sparks: a little burst when you pick something up, pull a lever or light a beacon.
    this.sparks = this.sparks.filter((sp) => {
      const k = (now - sp.born) / 700;
      if (k >= 1) return false;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + sp.born;
        const d = (0.2 + 0.7 * ease(k)) * t;
        g.fillStyle(sp.color, (1 - k) * 0.9);
        g.fillCircle(sp.x * t + Math.cos(a) * d, sp.y * t + Math.sin(a) * d, 1.6 * (1 - k) + 0.5);
      }
      return true;
    });

    // The flood: a glowing waterline with dark water below (spec 5).
    if (s.flood !== null) {
      const top = s.flood * t;
      const width = this.level.grid.width * t;
      const bottom = this.level.grid.height * t;
      if (top < bottom) {
        g.fillStyle(0x0b3a8a, 0.35);
        g.fillRect(0, top, width, bottom - top);
        const points: Phaser.Math.Vector2[] = [];
        for (let x = 0; x <= width; x += t / 4) {
          const wave =
            Math.sin(x / (t * 0.9) + now / 260) * 0.08 + Math.sin(x / (t * 2.3) - now / 520) * 0.06;
          points.push(new Phaser.Math.Vector2(x, top + wave * t));
        }
        if (this.softGlow) {
          this.glow.lineStyle(6, WATER, 0.8);
          this.glow.strokePoints(points);
        }
        g.lineStyle(2, 0x9fdcff, 0.9);
        g.strokePoints(points);
      }
    }
  }

  private drawRing(
    g: Phaser.GameObjects.Graphics,
    ring: Ring,
    now: number,
    speed: number,
  ): boolean {
    const t = this.tile;
    const age = now - ring.born;
    const reachMs = ring.maxRadius / speed;
    const tailMs = 380;
    if (age > reachMs + tailMs) return false;
    const r = Math.min(ring.maxRadius, age * speed);
    const fadeOut = age > reachMs ? 1 - (age - reachMs) / tailMs : 1;
    const alpha = (1 - 0.55 * (r / ring.maxRadius) ** 2) * fadeOut;
    const cx = ring.x * t;
    const cy = ring.y * t;
    // Soft trailing gradient behind the ring front.
    const trail = ring.first ? 7 : 5;
    for (let i = trail; i >= 1; i--) {
      const rr = r - i * 0.11;
      if (rr <= 0) continue;
      g.lineStyle(3.2, ring.color, alpha * 0.2 * (1 - i / (trail + 1)));
      g.strokeCircle(cx, cy, rr * t);
    }
    if (this.softGlow) {
      this.glow.lineStyle(ring.first ? 9 : 6, ring.color, alpha);
      this.glow.strokeCircle(cx, cy, r * t);
    } else {
      g.lineStyle(ring.first ? 12 : 8, ring.color, alpha * 0.16);
      g.strokeCircle(cx, cy, r * t);
    }
    g.lineStyle(
      ring.first ? 2.8 : 2.2,
      ring.color === COLORS.cyan ? COLORS.ringCore : ring.color,
      alpha,
    );
    g.strokeCircle(cx, cy, r * t);
    this.future?.decorateRing(g, cx, cy, r * t, alpha, ring.color, now, this.calm);
    // Big pings have a second, slower ring (spec 7).
    if (ring.charge >= 0.5 || ring.first) {
      const r2 = Math.min(ring.maxRadius, age * speed * 0.6);
      g.lineStyle(5, ring.color, alpha * 0.1);
      g.strokeCircle(cx, cy, r2 * t);
      g.lineStyle(1.4, ring.color, alpha * 0.55);
      g.strokeCircle(cx, cy, r2 * t);
    }
    // Sparkles riding the ring front on the first ping and on big pings.
    if (ring.first || ring.charge >= 0.8) {
      const n = ring.first ? 36 : 22;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.2;
        const jitter = 0.05 * Math.sin(now * 0.02 + i * 3.1);
        const sr = (r + jitter) * t;
        const tw = 0.5 + 0.5 * Math.sin(now * 0.03 + i * 7.7);
        g.fillStyle(0xffffff, alpha * tw * 0.9);
        g.fillCircle(cx + Math.cos(a) * sr, cy + Math.sin(a) * sr, 1.1 + tw);
      }
    }
    return true;
  }

  /** How visible a lit floor feature is now (0 = not at all): same timing as walls. */
  private featureAlpha(m: FeatureMemory, now: number): number {
    const age = now - m.revealAt;
    if (age < 0) return 0;
    if (age < FLASH_MS) return 1;
    if (age < FADE_MS)
      return 1 - (1 - MEMORY_ALPHA) * ease((age - FLASH_MS) / (FADE_MS - FLASH_MS));
    if (age < MEMORY_MS) return MEMORY_ALPHA * (1 - (age - FADE_MS) / (MEMORY_MS - FADE_MS));
    return -1;
  }

  private drawEntities(now: number, s: DrawState): void {
    const g = this.entities;
    const t = this.tile;
    const { player } = s;
    g.clear();

    // Things you can feel right next to you, or that a pulse lit up.
    const shown = new Map<string, { f: LitFeature; a: number }>();
    for (const [key, m] of this.features) {
      const a = this.featureAlpha(m, now);
      if (a < 0) {
        this.features.delete(key);
        continue;
      }
      if (a > 0) shown.set(key, { f: m.f, a });
    }
    for (const item of this.level.items) {
      if (!s.itemPresent(item.id)) continue;
      const d = Math.hypot(item.tx + 0.5 - player.x, item.ty + 0.5 - player.y);
      const range = item.kind === 'firefly' ? FIREFLY_RANGE : FEEL_RANGE;
      if (d > range) continue;
      const key = `${item.kind}:${item.tx},${item.ty}`;
      const a = 0.9 * (1 - d / range) + 0.1;
      const cur = shown.get(key);
      if (!cur || cur.a < a)
        shown.set(key, { f: { kind: item.kind, tx: item.tx, ty: item.ty, dist: d }, a });
    }
    for (const { f, a } of shown.values()) this.drawFeature(g, f, a, now, s);

    // Checkpoint beacons: always visible; the active one shines.
    this.level.checkpoints.forEach(([cx, cy], i) => {
      const active = i === s.checkpoint;
      const x = (cx + 0.5) * t;
      const y = (cy + 0.5) * t;
      const pulse = 0.5 + 0.5 * Math.sin(now / 500 + i);
      this.beaconGlows[i]?.setAlpha(active ? 0.55 + 0.25 * pulse : 0.18);
      const r = 0.16 * t;
      g.fillStyle(BEACON, active ? 0.95 : 0.4);
      g.fillTriangle(x, y - r * 1.6, x + r, y, x - r, y);
      g.fillTriangle(x, y + r * 1.6, x + r, y, x - r, y);
      if (active) {
        g.lineStyle(1.2, BEACON, 0.4 * pulse);
        g.strokeCircle(x, y, (0.35 + 0.15 * pulse) * t);
      }
    });

    // Exit: a warm light that gently breathes, with dust motes drifting in it.
    const breathe = 0.5 + 0.5 * Math.sin(now / 700);
    const ex = this.level.exit.x * t;
    const ey = this.level.exit.y * t;
    this.exitGlow.setScale(this.glowScale(3.4 + 0.4 * breathe)).setAlpha(0.55 + 0.2 * breathe);
    g.fillStyle(0xfff1c9, 0.9);
    g.fillCircle(ex, ey, 0.13 * t);
    for (let i = 0; i < 9; i++) {
      const phase = now / (2600 + i * 310) + i * 1.9;
      const rise = ((now / 40 + i * 37) % 30) * 0.02;
      const mx = ex + Math.sin(phase * 1.3 + i) * 0.75 * t;
      const my = ey + (Math.cos(phase + i * 2.3) * 0.6 - rise) * t;
      const tw = 0.5 + 0.5 * Math.sin(now / 300 + i * 2.1);
      g.fillStyle(0xffe2a0, 0.25 + 0.45 * tw);
      g.fillCircle(mx, my, 0.9 + tw * 0.8);
    }

    // Moss: tiny bright specks over its glow.
    for (const [mx, my] of this.level.moss) {
      for (let i = 0; i < 5; i++) {
        const tw = 0.5 + 0.5 * Math.sin(now / 700 + i * 2.4 + mx);
        g.fillStyle(MOSS, 0.4 + 0.4 * tw);
        g.fillCircle(
          (mx + 0.5 + Math.sin(i * 2.1) * 0.25) * t,
          (my + 0.5 + Math.cos(i * 1.7) * 0.25) * t,
          1.1,
        );
      }
    }

    // Creature silhouettes where a pulse caught them (they keep moving in the dark).
    this.ghosts = this.ghosts.filter((gh) => {
      const k = (now - gh.born) / GHOST_MS;
      if (k >= 1) {
        gh.glow.destroy();
        return false;
      }
      const a = k < 0.08 ? 1 : 1 - ease((k - 0.08) / 0.92);
      const shiver = k < 0.25 ? Math.sin(now * 0.08) * 0.6 * (1 - k * 4) : 0;
      gh.glow.setAlpha(0.7 * a);
      this.drawCreature(g, gh.kind, gh.x * t + shiver, gh.y * t, a, now);
      return true;
    });

    // Stones in flight: a small arc through the air.
    for (const f of this.flights) {
      const k = Math.min(1, (now - f.born) / Math.max(1, f.ms));
      const x = (f.s.fromX + (f.s.toX - f.s.fromX) * k) * t;
      const y = (f.s.fromY + (f.s.toY - f.s.fromY) * k) * t - Math.sin(Math.PI * k) * 0.6 * t;
      g.fillStyle(STONE, 1);
      g.fillCircle(x, y, 0.09 * t);
      if (this.softGlow) {
        this.glow.fillStyle(STONE, 0.7);
        this.glow.fillCircle(x, y, 0.14 * t);
      }
    }

    // Aiming a stone: a dotted arc to where it will land.
    const px = player.x * t;
    const py = player.y * t;
    if (s.aim) {
      const n = 14;
      for (let i = 1; i <= n; i++) {
        const k = i / n;
        const x = px + (s.aim.x * t - px) * k;
        const y = py + (s.aim.y * t - py) * k - Math.sin(Math.PI * k) * 0.6 * t;
        g.fillStyle(STONE, 0.25 + 0.5 * k);
        g.fillCircle(x, y, 1.6);
      }
      g.lineStyle(1.4, STONE, 0.6);
      g.strokeCircle(s.aim.x * t, s.aim.y * t, 0.3 * t);
    }

    // Charge preview: how far this ping will reach.
    if (s.charge !== null) {
      const R =
        TUNING.pulse.revealSmall + (TUNING.pulse.revealBig - TUNING.pulse.revealSmall) * s.charge;
      const wobble = s.charge >= 1 ? 0.06 * Math.sin(now * 0.04) : 0;
      g.lineStyle(1.5, COLORS.cyan, 0.1 + 0.2 * s.charge);
      g.strokeCircle(px, py, (R + wobble) * t);
    }

    // Player: a warm figure with a soft aura (spec 3.1, 7). The aura flares while charging; in a
    // hiding alcove the light dims to almost nothing.
    const c = s.charge ?? 0;
    const dim = s.hidden ? 0.35 : 1;
    this.aura
      .setPosition(px, py)
      .setScale(this.glowScale(2.3 + 0.8 * c))
      .setAlpha((0.4 + 0.25 * c + 0.04 * Math.sin(now / 500)) * dim);
    if (this.softGlow) {
      this.glow.fillStyle(COLORS.amber, (0.85 + 0.15 * c) * dim);
      this.glow.fillCircle(px, py, TUNING.player.radius * t * (1.25 + 0.3 * c));
    }
    g.fillStyle(COLORS.amber, dim);
    g.fillCircle(px, py, TUNING.player.radius * t);
    g.fillStyle(0xfff6e5, dim);
    g.fillCircle(px, py, TUNING.player.radius * t * 0.48);
    if (s.hidden) {
      g.lineStyle(1.2, 0x5ee6b0, 0.5 + 0.2 * Math.sin(now / 400));
      g.strokeCircle(px, py, TUNING.player.radius * t * 1.9);
    }
  }

  private drawFeature(
    g: Phaser.GameObjects.Graphics,
    f: LitFeature,
    a: number,
    now: number,
    s: DrawState,
  ): void {
    const t = this.tile;
    const x0 = f.tx * t;
    const y0 = f.ty * t;
    const cx = x0 + t / 2;
    const cy = y0 + t / 2;
    switch (f.kind) {
      case 'water':
        // Ripples on a dark surface.
        g.fillStyle(WATER, 0.08 * a);
        g.fillRect(x0, y0, t, t);
        for (let i = 0; i < 2; i++) {
          const yy = y0 + t * (0.35 + 0.3 * i);
          g.lineStyle(1.2, WATER, 0.6 * a);
          g.beginPath();
          for (let k = 0; k <= 6; k++) {
            const xx = x0 + (t * k) / 6;
            const wy = yy + Math.sin(k * 1.3 + now / 400 + f.tx + i) * t * 0.04;
            if (k === 0) g.moveTo(xx, wy);
            else g.lineTo(xx, wy);
          }
          g.strokePath();
        }
        break;
      case 'alcove':
        // A safe nook: a soft arch.
        g.lineStyle(1.4, 0x5ee6b0, 0.6 * a);
        g.strokeRoundedRect(x0 + t * 0.12, y0 + t * 0.12, t * 0.76, t * 0.76, t * 0.3);
        break;
      case 'stone':
        g.fillStyle(STONE, 0.9 * a);
        g.fillEllipse(cx, cy, t * 0.26, t * 0.18);
        break;
      case 'key':
        g.lineStyle(2, COLORS.gold, a);
        g.strokeCircle(cx - t * 0.12, cy, t * 0.09);
        g.lineBetween(cx - t * 0.03, cy, cx + t * 0.22, cy);
        g.lineBetween(cx + t * 0.15, cy, cx + t * 0.15, cy + t * 0.08);
        break;
      case 'firefly': {
        const tw = 0.6 + 0.4 * Math.sin(now / 180 + f.tx * 3);
        const hx = cx + Math.sin(now / 700 + f.ty) * t * 0.12;
        const hy = cy + Math.cos(now / 900 + f.tx) * t * 0.1;
        if (this.softGlow) {
          this.glow.fillStyle(FIREFLY, 0.8 * a * tw);
          this.glow.fillCircle(hx, hy, t * 0.12);
        }
        g.fillStyle(FIREFLY, a * tw);
        g.fillCircle(hx, hy, t * 0.05);
        break;
      }
      case 'lever': {
        const index = this.level.levers.findIndex((l) => l.at[0] === f.tx && l.at[1] === f.ty);
        const pulled = index >= 0 && s.leverPulled(index);
        g.lineStyle(2.4, MATERIAL_COLOR.door, a);
        g.lineBetween(cx, cy + t * 0.2, cx + (pulled ? t * 0.2 : -t * 0.2), cy - t * 0.18);
        g.fillStyle(MATERIAL_COLOR.door, a);
        g.fillCircle(cx + (pulled ? t * 0.2 : -t * 0.2), cy - t * 0.18, t * 0.06);
        g.fillRect(cx - t * 0.15, cy + t * 0.18, t * 0.3, t * 0.06);
        break;
      }
      case 'lock':
        if (s.lockOpen(f.tx, f.ty)) break;
        g.lineStyle(2, MATERIAL_COLOR.door, a);
        g.strokeRect(cx - t * 0.12, cy - t * 0.02, t * 0.24, t * 0.2);
        g.beginPath();
        g.arc(cx, cy - t * 0.02, t * 0.08, Math.PI, 0);
        g.strokePath();
        break;
    }
  }

  /** Each creature has its own silhouette, not only its own colour (spec 4, 9). */
  private drawCreature(
    g: Phaser.GameObjects.Graphics,
    kind: CreatureKind,
    x: number,
    y: number,
    a: number,
    now: number,
  ): void {
    const r = TUNING.creatures.radius * this.tile;
    g.fillStyle(0x5a0016, 0.85 * a);
    g.lineStyle(1.6, COLORS.red, a);
    switch (kind) {
      case 'listener':
        // Round body with tall "ears".
        g.fillCircle(x, y, r);
        g.fillTriangle(x - r, y - r * 0.4, x - r * 0.45, y - r * 1.75, x - r * 0.05, y - r);
        g.fillTriangle(x + r, y - r * 0.4, x + r * 0.45, y - r * 1.75, x + r * 0.05, y - r);
        g.strokeCircle(x, y, r);
        g.lineBetween(x - r, y - r * 0.4, x - r * 0.45, y - r * 1.75);
        g.lineBetween(x - r * 0.45, y - r * 1.75, x - r * 0.05, y - r);
        g.lineBetween(x + r, y - r * 0.4, x + r * 0.45, y - r * 1.75);
        g.lineBetween(x + r * 0.45, y - r * 1.75, x + r * 0.05, y - r);
        break;
      case 'sleeper':
        // A low, curled hump with spines along its back.
        g.fillEllipse(x, y, r * 2.6, r * 1.5);
        g.strokeEllipse(x, y, r * 2.6, r * 1.5);
        for (let i = -2; i <= 2; i++) {
          const sx = x + i * r * 0.42;
          const sy = y - r * 0.62 + Math.abs(i) * r * 0.12;
          g.lineBetween(sx, sy, sx + r * 0.1, sy - r * 0.55);
        }
        break;
      case 'stalker': {
        // Tall and thin, with a long trailing tail.
        g.fillTriangle(x, y - r * 1.8, x + r * 0.6, y + r * 0.4, x - r * 0.6, y + r * 0.4);
        g.strokeTriangle(x, y - r * 1.8, x + r * 0.6, y + r * 0.4, x - r * 0.6, y + r * 0.4);
        const sway = Math.sin(now / 200) * r * 0.4;
        g.lineBetween(x, y + r * 0.4, x + sway, y + r * 1.4);
        g.lineBetween(x + sway, y + r * 1.4, x - sway * 0.5, y + r * 2.2);
        break;
      }
      case 'mimic': {
        // Exposed: a jagged star that won't hold still.
        const n = 7;
        const pts: Phaser.Math.Vector2[] = [];
        for (let i = 0; i < n * 2; i++) {
          const ang = (i / (n * 2)) * Math.PI * 2 + now / 900;
          const rr = i % 2 === 0 ? r * 1.4 : r * (0.55 + 0.15 * Math.sin(now / 90 + i));
          pts.push(new Phaser.Math.Vector2(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr));
        }
        g.fillPoints(pts, true);
        g.strokePoints(pts, true);
        break;
      }
    }
  }
}
