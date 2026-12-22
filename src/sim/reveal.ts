import type { TileGrid } from './grid';
import { lineOfSight } from './raycast';
import type { WallMaterial, WallSegment } from './walls';

/** A short piece of wall lit by a pulse; `dist` is how far the pulse travelled to reach it. */
export interface RevealPiece {
  /**
   * Stable across pulses (from the wall's position, not its index), so the renderer can remember
   * what was seen before even after a door opens and the wall list changes.
   */
  readonly key: number;
  /** Stable id of the whole wall the piece belongs to. */
  readonly wall: number;
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly dist: number;
  readonly material: WallMaterial;
  /** Seen in a crystal wall's reflection. */
  readonly reflected: boolean;
}

export const REVEAL_PIECE_LENGTH = 0.5;
const NUDGE = 0.02;
/** Pieces per wall in a key; also bounds the wall length (in pieces). */
export const PIECES_PER_WALL = 4096;

/** A wall's id from where it starts and which way it faces: survives rebuilding the wall list. */
export function wallId(w: WallSegment): number {
  const facing = w.nx === 1 ? 0 : w.nx === -1 ? 1 : w.ny === 1 ? 2 : 3;
  return ((w.ay * 1024 + w.ax) * 4 + facing) * 2 + (w.material === 'door' ? 1 : 0);
}

interface Candidate {
  readonly w: WallSegment;
  readonly id: number;
  readonly k: number;
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly mx: number;
  readonly my: number;
}

/** Splits every wall within `radius` of (ox, oy) that faces it into pieces. */
function* candidates(
  walls: readonly WallSegment[],
  ox: number,
  oy: number,
  radius: number,
): Generator<Candidate> {
  for (const w of walls) {
    // Back-facing: the origin is on the solid side of this edge.
    if ((ox - w.ax) * w.nx + (oy - w.ay) * w.ny <= 0) continue;
    const len = Math.hypot(w.bx - w.ax, w.by - w.ay);
    // Quick reject: nearest point of the whole segment is out of range.
    const t = Math.max(
      0,
      Math.min(1, ((ox - w.ax) * (w.bx - w.ax) + (oy - w.ay) * (w.by - w.ay)) / (len * len)),
    );
    if (Math.hypot(w.ax + (w.bx - w.ax) * t - ox, w.ay + (w.by - w.ay) * t - oy) > radius) continue;
    const id = wallId(w);
    const n = Math.max(1, Math.ceil(len / REVEAL_PIECE_LENGTH - 1e-9));
    for (let k = 0; k < n; k++) {
      const ax = w.ax + ((w.bx - w.ax) * k) / n;
      const ay = w.ay + ((w.by - w.ay) * k) / n;
      const bx = w.ax + ((w.bx - w.ax) * (k + 1)) / n;
      const by = w.ay + ((w.by - w.ay) * (k + 1)) / n;
      yield { w, id, k, ax, ay, bx, by, mx: (ax + bx) / 2, my: (ay + by) / 2 };
    }
  }
}

const piece = (c: Candidate, dist: number, reflected: boolean): RevealPiece => ({
  key: c.id * PIECES_PER_WALL + c.k,
  wall: c.id,
  ax: c.ax,
  ay: c.ay,
  bx: c.bx,
  by: c.by,
  dist,
  material: c.w.material,
  reflected,
});

/**
 * Wall pieces visible from `origin` within `radius` (spec 3.2): each wall is split into short
 * pieces; a piece is lit if it faces the origin and a straight line reaches it without crossing
 * a wall. Walls behind other walls stay dark. Crystal walls reflect the pulse once (spec 5): what
 * the lit part of a crystal "sees" is lit too, at the distance the bounced pulse travelled.
 * Result is sorted by distance.
 */
export function computeReveal(
  grid: TileGrid,
  walls: readonly WallSegment[],
  ox: number,
  oy: number,
  radius: number,
): RevealPiece[] {
  const pieces: RevealPiece[] = [];
  const seen = new Set<number>();
  const crystals: { c: Candidate; dist: number }[] = [];
  for (const c of candidates(walls, ox, oy, radius)) {
    const dist = Math.hypot(c.mx - ox, c.my - oy);
    if (dist > radius) continue;
    if (!lineOfSight(grid, ox, oy, c.mx + c.w.nx * NUDGE, c.my + c.w.ny * NUDGE)) continue;
    const p = piece(c, dist, false);
    pieces.push(p);
    seen.add(p.key);
    if (c.w.material === 'crystal') crystals.push({ c, dist });
  }
  for (const { c, dist } of crystals) reflect(grid, walls, ox, oy, radius, c, dist, pieces, seen);
  return pieces.sort((a, b) => a.dist - b.dist || a.key - b.key);
}

/**
 * The pulse bouncing off one lit crystal piece: mirror the origin across the crystal's line, and
 * light what that mirror image sees through the piece.
 */
function reflect(
  grid: TileGrid,
  walls: readonly WallSegment[],
  ox: number,
  oy: number,
  radius: number,
  crystal: Candidate,
  crystalDist: number,
  out: RevealPiece[],
  seen: Set<number>,
): void {
  const w = crystal.w;
  // Mirror image of the origin.
  const side = (ox - w.ax) * w.nx + (oy - w.ay) * w.ny;
  const ix = ox - 2 * side * w.nx;
  const iy = oy - 2 * side * w.ny;
  for (const c of candidates(walls, ix, iy, radius)) {
    if (c.w === w) continue;
    // Only what lies in front of the crystal can be seen in it.
    if ((c.mx - w.ax) * w.nx + (c.my - w.ay) * w.ny <= 0) continue;
    const dist = Math.hypot(c.mx - ix, c.my - iy);
    if (dist > radius || dist < crystalDist) continue;
    // Where the line from the image to the piece crosses the crystal's line.
    const denom = (c.mx - ix) * w.nx + (c.my - iy) * w.ny;
    if (Math.abs(denom) < 1e-9) continue;
    const s = ((w.ax - ix) * w.nx + (w.ay - iy) * w.ny) / denom;
    const qx = ix + (c.mx - ix) * s;
    const qy = iy + (c.my - iy) * s;
    // ...must be on this lit piece of crystal.
    const along = w.nx !== 0 ? qy : qx;
    const lo = w.nx !== 0 ? Math.min(crystal.ay, crystal.by) : Math.min(crystal.ax, crystal.bx);
    const hi = w.nx !== 0 ? Math.max(crystal.ay, crystal.by) : Math.max(crystal.ax, crystal.bx);
    if (along < lo - 1e-9 || along > hi + 1e-9) continue;
    const key = c.id * PIECES_PER_WALL + c.k;
    if (seen.has(key)) continue;
    if (
      !lineOfSight(
        grid,
        qx + w.nx * NUDGE,
        qy + w.ny * NUDGE,
        c.mx + c.w.nx * NUDGE,
        c.my + c.w.ny * NUDGE,
      )
    )
      continue;
    seen.add(key);
    out.push(piece(c, dist, true));
  }
}

/** Tiles of interest lit by a pulse (water, alcoves, items): in range and in line of sight. */
export function tileVisible(
  grid: TileGrid,
  ox: number,
  oy: number,
  tx: number,
  ty: number,
  radius: number,
): number | null {
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  const d = Math.hypot(cx - ox, cy - oy);
  if (d > radius) return null;
  return lineOfSight(grid, ox, oy, cx, cy) ? d : null;
}
