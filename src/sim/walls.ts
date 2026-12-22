import type { TileGrid } from './grid';

/**
 * A wall edge between a solid tile and an open tile, merged along straight runs.
 * (nx, ny) is the unit normal pointing into the open side: the side a pulse can see it from.
 */
export interface WallSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly nx: number;
  readonly ny: number;
}

export function buildWallSegments(grid: TileGrid): WallSegment[] {
  const segments: WallSegment[] = [];

  // Horizontal edges at y = row boundary, between tile (x, y-1) above and (x, y) below.
  for (let y = 0; y <= grid.height; y++) {
    for (const ny of [1, -1] as const) {
      let runStart = -1;
      for (let x = 0; x <= grid.width; x++) {
        const above = grid.isSolid(x, y - 1);
        const below = grid.isSolid(x, y);
        // ny = 1: solid above, open below (faces down). ny = -1: open above, solid below.
        const isEdge = x < grid.width && (ny === 1 ? above && !below : !above && below);
        if (isEdge && runStart < 0) runStart = x;
        if (!isEdge && runStart >= 0) {
          segments.push({ ax: runStart, ay: y, bx: x, by: y, nx: 0, ny });
          runStart = -1;
        }
      }
    }
  }

  // Vertical edges at x = column boundary, between tile (x-1, y) left and (x, y) right.
  for (let x = 0; x <= grid.width; x++) {
    for (const nx of [1, -1] as const) {
      let runStart = -1;
      for (let y = 0; y <= grid.height; y++) {
        const left = grid.isSolid(x - 1, y);
        const right = grid.isSolid(x, y);
        const isEdge = y < grid.height && (nx === 1 ? left && !right : !left && right);
        if (isEdge && runStart < 0) runStart = y;
        if (!isEdge && runStart >= 0) {
          segments.push({ ax: x, ay: runStart, bx: x, by: y, nx, ny: 0 });
          runStart = -1;
        }
      }
    }
  }

  return segments;
}
