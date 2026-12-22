import Phaser from 'phaser';
import type { RevealPiece } from '../../sim/reveal';
import type { SimEvent } from '../../sim/simulation';
import { TUNING } from '../../sim/tuning';
import type { Vec2 } from '../../sim/vec';
import { COLORS } from '../ui/theme';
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

interface WallMemory {
  readonly piece: RevealPiece;
  revealAt: number;
  pendingAt: number | null;
  /** 0..1 extra glow for the first, choreographed ping. */
  boost: number;
  pendingBoost: number;
}

interface WallStroke {
  readonly key: number;
  readonly wall: number;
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
}

interface Ripple {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly who: 'player' | 'creature';
  readonly alerted: boolean;
  readonly born: number;
}

interface Ghost {
  readonly x: number;
  readonly y: number;
  readonly born: number;
  readonly glow: Phaser.GameObjects.Image;
}

const ease = (k: number): number => 1 - (1 - k) * (1 - k);

/**
 * Draws the world in the "Neon Sonar" style (spec 7). World units are tiles; `tile` is CSS pixels
 * per tile. Light is drawn with additive blending, so overlapping glows brighten like real light;
 * the camera adds bloom on top where the GPU allows it.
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
  private readonly memory = new Map<number, WallMemory>();
  private rings: Ring[] = [];
  private ripples: Ripple[] = [];
  private ghosts: Ghost[] = [];
  private burstBorn = -Infinity;
  private burstStrength = 0;
  /** Pieces remembered and lines drawn last frame (capture-mode diagnostics). */
  stats = { pieces: 0, runs: 0 };
  /** Chromatic split in CSS px (heartbeat, catch); 0 = off. */
  aberration = 0;

  /**
   * With WebGL the glow is a real blur of the glow layer; without it (or on a slow phone) the
   * glow falls back to a few wide, faint strokes.
   */
  private softGlow: boolean;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Container,
    private readonly tile: number,
    private readonly exit: Vec2,
    renderScale: number,
  ) {
    const add = Phaser.BlendModes.ADD;
    this.exitGlow = this.glowImage(exit.x * tile, exit.y * tile, COLORS.gold);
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

  handle(e: SimEvent, now: number, player: Vec2, firstPing = false): void {
    switch (e.type) {
      case 'ping': {
        const speed = TUNING.pulse.ringSpeed / 1000;
        const boost = firstPing ? 1 : 0.35 * e.charge;
        for (const piece of e.pieces) {
          const at = now + piece.dist / speed;
          const m = this.memory.get(piece.key);
          if (!m) {
            this.memory.set(piece.key, {
              piece,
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
        this.rings.push({
          x: e.x,
          y: e.y,
          maxRadius: e.revealRadius,
          charge: e.charge,
          born: now,
          first: firstPing,
        });
        this.burstBorn = now;
        this.burstStrength = firstPing ? 1.4 : 0.6 + 0.6 * e.charge;
        this.burst.setPosition(e.x * this.tile, e.y * this.tile);
        break;
      }
      case 'footstep': {
        if (
          e.who === 'creature' &&
          Math.hypot(e.x - player.x, e.y - player.y) > CREATURE_RIPPLE_RANGE
        )
          break;
        this.ripples.push({
          x: e.x,
          y: e.y,
          radius: e.radius,
          who: e.who,
          alerted: e.alerted,
          born: now,
        });
        break;
      }
      case 'creature-revealed': {
        const glow = this.glowImage(e.x * this.tile, e.y * this.tile, COLORS.red);
        glow.setScale(this.glowScale(2.2));
        this.ghosts.push({ x: e.x, y: e.y, born: now, glow });
        break;
      }
      default:
        break;
    }
  }

  /** After a catch: clear the effects but keep the remembered walls. */
  resetEffects(): void {
    this.rings = [];
    this.ripples = [];
    for (const gh of this.ghosts) gh.glow.destroy();
    this.ghosts = [];
    this.burstBorn = -Infinity;
  }

  draw(now: number, player: Vec2, charge: number | null): void {
    this.drawWalls(now);
    this.drawFx(now);
    this.drawEntities(now, player, charge);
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
      const wall = Math.floor(key / 4096);
      const flashMs = FLASH_MS + (FIRST_FLASH_MS - FLASH_MS) * Math.min(1, m.boost);
      let alpha: number;
      let core: number;
      let glow: number;
      let hot = 0;
      if (age < flashMs) {
        alpha = 1;
        core = 2.4 + 0.6 * m.boost;
        glow = 9 + 5 * m.boost;
        hot = 1 - age / flashMs;
      } else if (age < FADE_MS) {
        const k = (age - flashMs) / (FADE_MS - flashMs);
        alpha = 1 - (1 - MEMORY_ALPHA) * ease(k);
        core = 2 - 0.7 * k;
        glow = 8 - 5 * k;
        // A slight flicker while fading (spec 7), different for each wall.
        alpha *= 0.88 + 0.12 * Math.sin(now * 0.021 + wall * 1.7);
      } else {
        const k = (age - FADE_MS) / (MEMORY_MS - FADE_MS);
        alpha = MEMORY_ALPHA * (1 - k);
        core = 1.3;
        glow = 0;
      }
      const p = m.piece;
      strokes.push({
        key,
        wall,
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
    for (const r of runs) {
      if (r.glow > 0) {
        const ga = r.alpha * (1 + 0.8 * r.hot);
        if (this.softGlow) {
          // Blurred by the filter into a smooth halo.
          gl.lineStyle(r.glow * 0.8, COLORS.cyan, Math.min(1, ga));
          gl.lineBetween(r.ax, r.ay, r.bx, r.by);
        } else {
          g.lineStyle(r.glow * 1.5, COLORS.cyan, ga * 0.05);
          g.lineBetween(r.ax, r.ay, r.bx, r.by);
          g.lineStyle(r.glow * 0.7, COLORS.cyan, ga * 0.1);
          g.lineBetween(r.ax, r.ay, r.bx, r.by);
        }
      }
      g.lineStyle(r.core, r.hot > 0 ? COLORS.ringCore : COLORS.cyan, r.alpha);
      g.lineBetween(r.ax, r.ay, r.bx, r.by);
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

  private drawFx(now: number): void {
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

    this.rings = this.rings.filter((ring) => {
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
        g.lineStyle(3.2, COLORS.cyan, alpha * 0.2 * (1 - i / (trail + 1)));
        g.strokeCircle(cx, cy, rr * t);
      }
      if (this.softGlow) {
        this.glow.lineStyle(ring.first ? 9 : 6, COLORS.cyan, alpha);
        this.glow.strokeCircle(cx, cy, r * t);
      } else {
        g.lineStyle(ring.first ? 12 : 8, COLORS.cyan, alpha * 0.16);
        g.strokeCircle(cx, cy, r * t);
      }
      g.lineStyle(ring.first ? 2.8 : 2.2, COLORS.ringCore, alpha);
      g.strokeCircle(cx, cy, r * t);
      // Big pings have a second, slower ring (spec 7).
      if (ring.charge >= 0.5 || ring.first) {
        const r2 = Math.min(ring.maxRadius, age * speed * 0.6);
        g.lineStyle(5, COLORS.cyan, alpha * 0.1);
        g.strokeCircle(cx, cy, r2 * t);
        g.lineStyle(1.4, COLORS.cyan, alpha * 0.55);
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
    });

    this.ripples = this.ripples.filter((rp) => {
      const k = (now - rp.born) / RIPPLE_MS;
      if (k >= 1) return false;
      const r = Math.max(1, (0.15 + (rp.radius - 0.15) * ease(k)) * t);
      const fade = (1 - k) * (1 - k);
      if (rp.who === 'player') {
        g.lineStyle(1.3, 0xd8f6ff, 0.4 * fade);
      } else {
        g.lineStyle(rp.alerted ? 5 : 3.5, COLORS.red, (rp.alerted ? 0.2 : 0.12) * fade);
        g.strokeCircle(rp.x * t, rp.y * t, r);
        g.lineStyle(rp.alerted ? 1.8 : 1.2, COLORS.red, (rp.alerted ? 0.95 : 0.65) * fade);
      }
      g.strokeCircle(rp.x * t, rp.y * t, r);
      return true;
    });
  }

  private drawEntities(now: number, player: Vec2, charge: number | null): void {
    const g = this.entities;
    const t = this.tile;
    g.clear();

    // Exit: a warm light that gently breathes, with dust motes drifting in it.
    const breathe = 0.5 + 0.5 * Math.sin(now / 700);
    const ex = this.exit.x * t;
    const ey = this.exit.y * t;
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
      const x = gh.x * t + shiver;
      const y = gh.y * t;
      const r = TUNING.listener.radius * t;
      g.fillStyle(0x5a0016, 0.85 * a);
      g.fillCircle(x, y, r);
      // "Ears": the Listener's silhouette differs by shape, not only colour (spec 9).
      g.fillTriangle(x - r, y - r * 0.4, x - r * 0.45, y - r * 1.75, x - r * 0.05, y - r);
      g.fillTriangle(x + r, y - r * 0.4, x + r * 0.45, y - r * 1.75, x + r * 0.05, y - r);
      g.lineStyle(1.6, COLORS.red, a);
      g.strokeCircle(x, y, r);
      g.lineBetween(x - r, y - r * 0.4, x - r * 0.45, y - r * 1.75);
      g.lineBetween(x - r * 0.45, y - r * 1.75, x - r * 0.05, y - r);
      g.lineBetween(x + r, y - r * 0.4, x + r * 0.45, y - r * 1.75);
      g.lineBetween(x + r * 0.45, y - r * 1.75, x + r * 0.05, y - r);
      return true;
    });

    // Charge preview: how far this ping will reach.
    const px = player.x * t;
    const py = player.y * t;
    if (charge !== null) {
      const R =
        TUNING.pulse.revealSmall + (TUNING.pulse.revealBig - TUNING.pulse.revealSmall) * charge;
      const wobble = charge >= 1 ? 0.06 * Math.sin(now * 0.04) : 0;
      g.lineStyle(1.5, COLORS.cyan, 0.1 + 0.2 * charge);
      g.strokeCircle(px, py, (R + wobble) * t);
    }

    // Player: a warm figure with a soft aura (spec 3.1, 7). The aura flares while charging.
    const c = charge ?? 0;
    this.aura
      .setPosition(px, py)
      .setScale(this.glowScale(2.3 + 0.8 * c))
      .setAlpha(0.4 + 0.25 * c + 0.04 * Math.sin(now / 500));
    if (this.softGlow) {
      this.glow.fillStyle(COLORS.amber, 0.85 + 0.15 * c);
      this.glow.fillCircle(px, py, TUNING.player.radius * t * (1.25 + 0.3 * c));
    }
    g.fillStyle(COLORS.amber, 1);
    g.fillCircle(px, py, TUNING.player.radius * t);
    g.fillStyle(0xfff6e5, 1);
    g.fillCircle(px, py, TUNING.player.radius * t * 0.48);
  }
}
