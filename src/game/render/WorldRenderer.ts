import type Phaser from 'phaser';
import type { RevealPiece } from '../../sim/reveal';
import type { SimEvent } from '../../sim/simulation';
import { TUNING } from '../../sim/tuning';
import type { Vec2 } from '../../sim/vec';
import { COLORS } from '../ui/theme';

/** Timings for the wall reveal (spec 3.2, 7). */
const FLASH_MS = 140;
const FADE_MS = 2500;
const MEMORY_MS = 8000;
const MEMORY_ALPHA = 0.26;
const RIPPLE_MS = 700;
const GHOST_MS = 1600;
/** Creature footsteps further than this from the player are not drawn. */
const CREATURE_RIPPLE_RANGE = 9;

interface WallMemory {
  readonly piece: RevealPiece;
  revealAt: number;
  pendingAt: number | null;
}

interface Ring {
  readonly x: number;
  readonly y: number;
  readonly maxRadius: number;
  readonly charge: number;
  readonly born: number;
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
}

/**
 * Draws the world in "Neon Sonar" style (simple graphics for milestone 2; the full look comes in
 * milestone 3). World units are tiles; `tile` is CSS pixels per tile.
 */
export class WorldRenderer {
  private readonly walls: Phaser.GameObjects.Graphics;
  private readonly fx: Phaser.GameObjects.Graphics;
  private readonly entities: Phaser.GameObjects.Graphics;
  private readonly memory = new Map<number, WallMemory>();
  private rings: Ring[] = [];
  private ripples: Ripple[] = [];
  private ghosts: Ghost[] = [];

  constructor(
    scene: Phaser.Scene,
    layer: Phaser.GameObjects.Container,
    private readonly tile: number,
    private readonly exit: Vec2,
  ) {
    this.walls = scene.add.graphics();
    this.fx = scene.add.graphics();
    this.entities = scene.add.graphics();
    layer.add([this.walls, this.fx, this.entities]);
  }

  handle(e: SimEvent, now: number, player: Vec2): void {
    switch (e.type) {
      case 'ping': {
        const speed = TUNING.pulse.ringSpeed / 1000;
        for (const piece of e.pieces) {
          const at = now + piece.dist / speed;
          const m = this.memory.get(piece.key);
          if (!m) this.memory.set(piece.key, { piece, revealAt: at, pendingAt: null });
          else m.pendingAt = at;
        }
        this.rings.push({ x: e.x, y: e.y, maxRadius: e.revealRadius, charge: e.charge, born: now });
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
      case 'creature-revealed':
        this.ghosts.push({ x: e.x, y: e.y, born: now });
        break;
      default:
        break;
    }
  }

  /** After a catch: clear the effects but keep the remembered walls. */
  resetEffects(): void {
    this.rings = [];
    this.ripples = [];
    this.ghosts = [];
  }

  draw(now: number, player: Vec2, charge: number | null): void {
    this.drawWalls(now);
    this.drawFx(now);
    this.drawEntities(now, player, charge);
  }

  private drawWalls(now: number): void {
    const g = this.walls;
    const t = this.tile;
    g.clear();
    for (const [key, m] of this.memory) {
      if (m.pendingAt !== null && now >= m.pendingAt) {
        m.revealAt = m.pendingAt;
        m.pendingAt = null;
      }
      const age = now - m.revealAt;
      if (age < 0) continue;
      if (age > MEMORY_MS && m.pendingAt === null) {
        this.memory.delete(key);
        continue;
      }
      let alpha: number;
      let width: number;
      if (age < FLASH_MS) {
        alpha = 1;
        width = 2.8;
      } else if (age < FADE_MS) {
        const k = (age - FLASH_MS) / (FADE_MS - FLASH_MS);
        alpha = 1 - (1 - MEMORY_ALPHA) * (1 - (1 - k) * (1 - k));
        width = 2.2 - 0.8 * k;
        // Slight flicker while fading (spec 7), stable per piece.
        alpha *= 0.9 + 0.1 * Math.sin(now * 0.025 + key);
      } else {
        const k = (age - FADE_MS) / (MEMORY_MS - FADE_MS);
        alpha = MEMORY_ALPHA * (1 - k);
        width = 1.4;
      }
      const p = m.piece;
      g.lineStyle(width, age < FLASH_MS ? COLORS.ringCore : COLORS.cyan, alpha);
      g.lineBetween(p.ax * t, p.ay * t, p.bx * t, p.by * t);
    }
  }

  private drawFx(now: number): void {
    const g = this.fx;
    const t = this.tile;
    g.clear();
    const speed = TUNING.pulse.ringSpeed / 1000;

    this.rings = this.rings.filter((ring) => {
      const age = now - ring.born;
      const reachMs = ring.maxRadius / speed;
      if (age > reachMs + 350) return false;
      const r = Math.min(ring.maxRadius, age * speed);
      const fadeOut = age > reachMs ? 1 - (age - reachMs) / 350 : 1;
      const alpha = (1 - 0.6 * (r / ring.maxRadius) ** 2) * fadeOut;
      g.lineStyle(6, COLORS.cyan, alpha * 0.18);
      g.strokeCircle(ring.x * t, ring.y * t, r * t);
      g.lineStyle(2, COLORS.ringCore, alpha);
      g.strokeCircle(ring.x * t, ring.y * t, r * t);
      if (ring.charge >= 0.5) {
        const r2 = Math.min(ring.maxRadius, age * speed * 0.62);
        g.lineStyle(1.5, COLORS.cyan, alpha * 0.6);
        g.strokeCircle(ring.x * t, ring.y * t, r2 * t);
      }
      return true;
    });

    this.ripples = this.ripples.filter((rp) => {
      const k = (now - rp.born) / RIPPLE_MS;
      if (k >= 1) return false;
      const r = (0.15 + (rp.radius - 0.15) * k) * t;
      if (rp.who === 'player') {
        g.lineStyle(1.2, 0xd8f6ff, 0.35 * (1 - k));
      } else {
        g.lineStyle(rp.alerted ? 2.2 : 1.4, COLORS.red, (rp.alerted ? 0.9 : 0.6) * (1 - k));
      }
      g.strokeCircle(rp.x * t, rp.y * t, Math.max(1, r));
      return true;
    });
  }

  private drawEntities(now: number, player: Vec2, charge: number | null): void {
    const g = this.entities;
    const t = this.tile;
    g.clear();

    // Exit: a warm light that gently breathes.
    const breathe = 0.5 + 0.5 * Math.sin(now / 700);
    g.fillStyle(COLORS.gold, 0.07 + 0.05 * breathe);
    g.fillCircle(this.exit.x * t, this.exit.y * t, 1.1 * t);
    g.fillStyle(COLORS.gold, 0.14 + 0.06 * breathe);
    g.fillCircle(this.exit.x * t, this.exit.y * t, 0.6 * t);
    g.fillStyle(0xfff1c9, 0.85);
    g.fillCircle(this.exit.x * t, this.exit.y * t, 0.16 * t);

    // Creature silhouettes where a pulse caught them (they keep moving in the dark).
    this.ghosts = this.ghosts.filter((gh) => {
      const k = (now - gh.born) / GHOST_MS;
      if (k >= 1) return false;
      const a = 1 - k * k;
      const r = TUNING.listener.radius * t;
      g.fillStyle(COLORS.red, 0.55 * a);
      g.fillCircle(gh.x * t, gh.y * t, r);
      g.lineStyle(2, COLORS.red, 0.95 * a);
      g.strokeCircle(gh.x * t, gh.y * t, r * 1.25);
      // "Ears": the Listener's silhouette differs by shape, not only colour (spec 9).
      g.fillTriangle(
        gh.x * t - r,
        gh.y * t - r * 0.4,
        gh.x * t - r * 0.4,
        gh.y * t - r * 1.6,
        gh.x * t - r * 0.1,
        gh.y * t - r,
      );
      g.fillTriangle(
        gh.x * t + r,
        gh.y * t - r * 0.4,
        gh.x * t + r * 0.4,
        gh.y * t - r * 1.6,
        gh.x * t + r * 0.1,
        gh.y * t - r,
      );
      return true;
    });

    // Charge preview: how far this ping will reach.
    if (charge !== null) {
      const R =
        TUNING.pulse.revealSmall + (TUNING.pulse.revealBig - TUNING.pulse.revealSmall) * charge;
      g.lineStyle(1.5, COLORS.cyan, 0.12 + 0.18 * charge);
      g.strokeCircle(player.x * t, player.y * t, R * t);
    }

    // Player: warm figure with a faint aura (spec 3.1, 7).
    const px = player.x * t;
    const py = player.y * t;
    g.fillStyle(COLORS.amber, 0.05);
    g.fillCircle(px, py, 1.15 * t);
    g.fillStyle(COLORS.amber, 0.06);
    g.fillCircle(px, py, 0.7 * t);
    g.fillStyle(COLORS.amber, 1);
    g.fillCircle(px, py, TUNING.player.radius * t);
    g.fillStyle(0xfff6e5, 1);
    g.fillCircle(px, py, TUNING.player.radius * t * 0.45);
  }
}
