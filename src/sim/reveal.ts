import type { TileGrid } from './grid';
import { lineOfSight } from './raycast';
import type { WallSegment } from './walls';

/** A short piece of wall lit by a pulse; `dist` is from the pulse origin to its midpoint. */
export interface RevealPiece {
  /** Stable across pulses, so the renderer can remember what was seen before. */
  readonly key: number;
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly dist: number;
}

export const REVEAL_PIECE_LENGTH = 0.5;
const NUDGE = 0.02;

/**
 * Wall pieces visible from `origin` within `radius` (spec 3.2): each wall is split into short
 * pieces; a piece is lit if it faces the origin and a straight line reaches it without crossing
 * a wall. Walls behind other walls stay dark. Result is sorted by distance.
 */
export function computeReveal(
  grid: TileGrid,
  walls: readonly WallSegment[],
  ox: number,
  oy: number,
  radius: number,
): RevealPiece[] {
  const pieces: RevealPiece[] = [];
  walls.forEach((w, wi) => {
    // Back-facing: the origin is on the solid side of this edge.
    if ((ox - w.ax) * w.nx + (oy - w.ay) * w.ny <= 0) return;
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay);
    // Quick reject: nearest point of the whole segment is out of range.
    const t = Math.max(
      0,
      Math.min(1, ((ox - w.ax) * (w.bx - w.ax) + (oy - w.ay) * (w.by - w.ay)) / (len * len)),
    );
    if (Math.hypot(w.ax + (w.bx - w.ax) * t - ox, w.ay + (w.by - w.ay) * t - oy) > radius) return;

    const n = Math.max(1, Math.ceil(len / REVEAL_PIECE_LENGTH - 1e-9));
    for (let k = 0; k < n; k++) {
      const ax = w.ax + ((w.bx - w.ax) * k) / n;
      const ay = w.ay + ((w.by - w.ay) * k) / n;
      const bx = w.ax + ((w.bx - w.ax) * (k + 1)) / n;
      const by = w.ay + ((w.by - w.ay) * (k + 1)) / n;
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const dist = Math.hypot(mx - ox, my - oy);
      if (dist > radius) continue;
      if (!lineOfSight(grid, ox, oy, mx + w.nx * NUDGE, my + w.ny * NUDGE)) continue;
      pieces.push({ key: wi * 4096 + k, ax, ay, bx, by, dist });
    }
  });
  return pieces.sort((a, b) => a.dist - b.dist || a.key - b.key);
}
