import type { TileGrid } from './grid';

/**
 * Walks every tile the segment a→b passes through (Amanatides–Woo grid traversal) and calls
 * `visit(tx, ty)` for each, starting with a's tile. Stops early when `visit` returns false.
 * Exact corner crossings step diagonally; `corner(tx1, ty1, tx2, ty2)` is told about the two tiles
 * beside the corner, and can stop the walk too.
 */
export function traverseTiles(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  visit: (tx: number, ty: number) => boolean,
  corner?: (sideAx: number, sideAy: number, sideBx: number, sideBy: number) => boolean,
): void {
  let tx = Math.floor(ax);
  let ty = Math.floor(ay);
  if (!visit(tx, ty)) return;

  const dx = bx - ax;
  const dy = by - ay;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = stepX > 0 ? (tx + 1 - ax) * tDeltaX : stepX < 0 ? (ax - tx) * tDeltaX : Infinity;
  let tMaxY = stepY > 0 ? (ty + 1 - ay) * tDeltaY : stepY < 0 ? (ay - ty) * tDeltaY : Infinity;

  for (let guard = 0; guard < 100_000; guard++) {
    const tNext = Math.min(tMaxX, tMaxY);
    if (tNext > 1) return; // b lies in the current tile
    if (Math.abs(tMaxX - tMaxY) < 1e-9) {
      if (corner && !corner(tx + stepX, ty, tx, ty + stepY)) return;
      tx += stepX;
      ty += stepY;
      tMaxX += tDeltaX;
      tMaxY += tDeltaY;
    } else if (tMaxX < tMaxY) {
      tx += stepX;
      tMaxX += tDeltaX;
    } else {
      ty += stepY;
      tMaxY += tDeltaY;
    }
    if (!visit(tx, ty)) return;
  }
}

/** True if nothing solid lies on the straight line a→b. Diagonal pinholes between two walls block. */
export function lineOfSight(
  grid: TileGrid,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): boolean {
  let clear = true;
  traverseTiles(
    ax,
    ay,
    bx,
    by,
    (tx, ty) => (clear = !grid.isSolid(tx, ty)),
    (x1, y1, x2, y2) => (clear = !(grid.isSolid(x1, y1) && grid.isSolid(x2, y2))),
  );
  return clear;
}

/** Number of separate solid runs (walls) crossed by the straight line a→b. */
export function wallsBetween(
  grid: TileGrid,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  let count = 0;
  let inWall = false;
  traverseTiles(ax, ay, bx, by, (tx, ty) => {
    const solid = grid.isSolid(tx, ty);
    if (solid && !inWall) count++;
    inWall = solid;
    return true;
  });
  return count;
}
