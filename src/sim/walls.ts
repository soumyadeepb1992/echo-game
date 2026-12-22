import { Tile, type TileGrid } from './grid';

export type WallMaterial = 'rock' | 'crystal' | 'door';

/**
 * A wall edge between a solid tile and an open tile, merged along straight runs of the same
 * material. (nx, ny) is the unit normal pointing into the open side: the side a pulse can see it
 * from.
 */
export interface WallSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly nx: number;
  readonly ny: number;
  readonly material: WallMaterial;
}

function materialOf(grid: TileGrid, tx: number, ty: number): WallMaterial {
  const t = grid.tileAt(tx, ty);
  if (t === Tile.Crystal) return 'crystal';
  if (t === Tile.Door || t === Tile.LockedDoor) return 'door';
  return 'rock';
}

export function buildWallSegments(grid: TileGrid): WallSegment[] {
  const segments: WallSegment[] = [];

  // Horizontal edges at y = row boundary, between tile (x, y-1) above and (x, y) below.
  for (let y = 0; y <= grid.height; y++) {
    for (const ny of [1, -1] as const) {
      let runStart = -1;
      let runMat: WallMaterial = 'rock';
      for (let x = 0; x <= grid.width; x++) {
        const above = grid.isSolid(x, y - 1);
        const below = grid.isSolid(x, y);
        // ny = 1: solid above, open below (faces down). ny = -1: open above, solid below.
        const isEdge = x < grid.width && (ny === 1 ? above && !below : !above && below);
        const mat: WallMaterial = isEdge ? materialOf(grid, x, ny === 1 ? y - 1 : y) : runMat;
        if (runStart >= 0 && (!isEdge || mat !== runMat)) {
          segments.push({ ax: runStart, ay: y, bx: x, by: y, nx: 0, ny, material: runMat });
          runStart = -1;
        }
        if (isEdge && runStart < 0) {
          runStart = x;
          runMat = mat;
        }
      }
    }
  }

  // Vertical edges at x = column boundary, between tile (x-1, y) left and (x, y) right.
  for (let x = 0; x <= grid.width; x++) {
    for (const nx of [1, -1] as const) {
      let runStart = -1;
      let runMat: WallMaterial = 'rock';
      for (let y = 0; y <= grid.height; y++) {
        const left = grid.isSolid(x - 1, y);
        const right = grid.isSolid(x, y);
        const isEdge = y < grid.height && (nx === 1 ? left && !right : !left && right);
        const mat: WallMaterial = isEdge ? materialOf(grid, nx === 1 ? x - 1 : x, y) : runMat;
        if (runStart >= 0 && (!isEdge || mat !== runMat)) {
          segments.push({ ax: x, ay: runStart, bx: x, by: y, nx, ny: 0, material: runMat });
          runStart = -1;
        }
        if (isEdge && runStart < 0) {
          runStart = y;
          runMat = mat;
        }
      }
    }
  }

  return segments;
}
