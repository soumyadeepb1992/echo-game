import Phaser from 'phaser';
import type { TileGrid } from '../../sim/grid';
import { lineOfSight } from '../../sim/raycast';
import { TUNING } from '../../sim/tuning';
import type { Vec2 } from '../../sim/vec';
import { COLORS } from '../ui/theme';

/** Which visual style the world is drawn in. "future" (holographic) is the default; "classic" is the original neon look. */
export type Look = 'classic' | 'future';

const MAGENTA = 0xff4fd8;
/** How long a floor tile's grid stays visible after the ping's front passes it. */
const GRID_MS = 2800;
const SWEEP_MS = 160;

interface LitTile {
  readonly tx: number;
  readonly ty: number;
  /** When the ping's front reaches the tile centre. */
  readonly at: number;
}

/**
 * The "future" look, the default since milestone 7: a holographic scan grid on the floor that the ping's wavefront lights
 * up, measuring ticks and a travelling spark on lit walls, a segmented rotating ping ring with a
 * magenta ghost, and a targeting reticle round the player. Only adds to the classic look; the
 * world is still revealed only by what the simulation lights.
 */
export class FutureLook {
  private readonly floor: Phaser.GameObjects.Graphics;
  private readonly top: Phaser.GameObjects.Graphics;
  private lit = new Map<number, LitTile>();

  constructor(
    scene: Phaser.Scene,
    layer: Phaser.GameObjects.Container,
    private readonly tile: number,
    private readonly grid: TileGrid,
  ) {
    const add = Phaser.BlendModes.ADD;
    this.floor = scene.add.graphics().setBlendMode(add);
    this.top = scene.add.graphics().setBlendMode(add);
    layer.addAt(this.floor, 0);
    layer.add(this.top);
  }

  /** A ping from (x, y): remember the floor tiles it can see and when its front reaches them. */
  onPing(x: number, y: number, radius: number, now: number): void {
    const speed = TUNING.pulse.ringSpeed / 1000;
    const r = Math.ceil(radius);
    for (let ty = Math.floor(y) - r; ty <= Math.floor(y) + r; ty++) {
      for (let tx = Math.floor(x) - r; tx <= Math.floor(x) + r; tx++) {
        if (!this.grid.isWalkable(tx, ty)) continue;
        const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
        if (d > radius) continue;
        if (!lineOfSight(this.grid, x, y, tx + 0.5, ty + 0.5)) continue;
        this.lit.set(ty * this.grid.width + tx, { tx, ty, at: now + d / speed });
      }
    }
  }

  reset(): void {
    this.lit.clear();
  }

  draw(now: number, player: Vec2, hidden: boolean, calm: boolean, reticle = true): void {
    const t = this.tile;
    const f = this.floor;
    f.clear();
    const w = this.grid.width;
    for (const [key, c] of this.lit) {
      const age = now - c.at;
      if (age < 0) continue;
      if (age > GRID_MS) {
        this.lit.delete(key);
        continue;
      }
      const k = age / GRID_MS;
      const alpha = age < SWEEP_MS ? 0.55 : 0.4 * (1 - k) * (1 - k);
      const x = c.tx * t;
      const y = c.ty * t;
      // The wavefront's sweep: a faint fill as it passes.
      if (age < SWEEP_MS) {
        f.fillStyle(COLORS.cyan, 0.09 * (1 - age / SWEEP_MS));
        f.fillRect(x, y, t, t);
      }
      // Grid lines: top and left edges, plus right and bottom where the next tile is not lit.
      f.lineStyle(1, COLORS.cyan, alpha * 0.55);
      f.lineBetween(x, y, x + t, y);
      f.lineBetween(x, y, x, y + t);
      if (!this.lit.has(key + 1)) f.lineBetween(x + t, y, x + t, y + t);
      if (!this.lit.has(key + w)) f.lineBetween(x, y + t, x + t, y + t);
      // A brighter cross where grid lines meet.
      const s = t * 0.09;
      f.lineStyle(1.4, 0xbff8ff, alpha);
      f.lineBetween(x - s, y, x + s, y);
      f.lineBetween(x, y - s, x, y + s);
    }

    // Targeting reticle round the player: a slowly turning hexagon and four corner brackets.
    const g = this.top;
    g.clear();
    if (!reticle) return;
    const px = player.x * t;
    const py = player.y * t;
    const spin = calm ? 0 : now * 0.0005;
    const a0 = hidden ? 0.25 : 0.55;
    const hex = t * 0.55;
    g.lineStyle(1.2, COLORS.cyan, a0);
    g.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = spin + (i / 6) * Math.PI * 2;
      const hx = px + Math.cos(a) * hex;
      const hy = py + Math.sin(a) * hex;
      if (i === 0) g.moveTo(hx, hy);
      else g.lineTo(hx, hy);
    }
    g.strokePath();
    const b = t * 0.82;
    const l = t * 0.22;
    g.lineStyle(1.6, 0xbff8ff, a0 * 0.9);
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const cx = px + sx * b;
      const cy = py + sy * b;
      g.lineBetween(cx, cy, cx - sx * l, cy);
      g.lineBetween(cx, cy, cx, cy - sy * l);
    }
  }

  /** Measuring ticks along a lit wall and a spark that runs along it. Coordinates in px. */
  decorateWall(
    g: Phaser.GameObjects.Graphics,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    alpha: number,
    color: number,
    wall: number,
    now: number,
    calm: boolean,
  ): void {
    if (alpha < 0.3) return;
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1) return;
    const dx = (bx - ax) / len;
    const dy = (by - ay) / len;
    const step = this.tile / 2;
    const tick = 3;
    g.lineStyle(1, color, alpha * 0.6);
    // Ticks on the world's half-tile marks, so they don't slide as runs merge and split.
    const along0 = ax * dx + ay * dy;
    const first = Math.ceil(along0 / step) * step - along0;
    for (let d = first; d <= len; d += step) {
      const x = ax + dx * d;
      const y = ay + dy * d;
      g.lineBetween(x - dy * tick, y + dx * tick, x + dy * tick, y - dx * tick);
    }
    if (calm || alpha < 0.55) return;
    // A spark running along the wall, a little different for each wall.
    const span = len + 40;
    const s = ((now * 0.11 + wall * 53) % span) - 20;
    const s0 = Math.max(0, s);
    const s1 = Math.min(len, s + 12);
    if (s1 > s0) {
      g.lineStyle(2, 0xffffff, alpha * 0.85);
      g.lineBetween(ax + dx * s0, ay + dy * s0, ax + dx * s1, ay + dy * s1);
    }
  }

  /** The ping ring's holographic extras: a rotating segmented ring and a magenta ghost. */
  decorateRing(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    radius: number,
    alpha: number,
    color: number,
    now: number,
    calm: boolean,
  ): void {
    // Only rings bigger than a tile: footstep ripples stay plain.
    if (radius < this.tile) return;
    const n = 40;
    const spin = calm ? 0 : now * 0.0007;
    const r = radius + 5;
    g.lineStyle(1.4, color, alpha * 0.7);
    // Each segment is 3 straight pieces in one path (Phaser draws any arc with ~100 lines).
    g.beginPath();
    for (let i = 0; i < n; i += 2) {
      const a = spin + (i / n) * Math.PI * 2;
      const step = (Math.PI * 2) / n / 3;
      g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      for (let k = 1; k <= 3; k++) {
        g.lineTo(cx + Math.cos(a + k * step) * r, cy + Math.sin(a + k * step) * r);
      }
    }
    g.strokePath();
    g.lineStyle(1, MAGENTA, alpha * 0.4);
    g.strokeCircle(cx, cy, Math.max(1, radius - 4));
  }
}
