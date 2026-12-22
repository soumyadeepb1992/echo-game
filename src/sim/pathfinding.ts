import type { TileGrid } from './grid';
import { MinHeap } from './heap';

export type Tile = readonly [number, number];

const SQRT2 = Math.SQRT2;
/** Fixed neighbour order: part of what makes paths deterministic. */
const DIRS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

interface Node {
  readonly i: number;
  readonly f: number;
  readonly h: number;
  readonly seq: number;
}

const nodeLess = (a: Node, b: Node): boolean =>
  a.f !== b.f ? a.f < b.f : a.h !== b.h ? a.h < b.h : a.seq < b.seq;

const octile = (dx: number, dy: number): number => {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  return Math.max(ax, ay) + (SQRT2 - 1) * Math.min(ax, ay);
};

/** Can we step from (x, y) by (dx, dy)? Diagonals may not cut wall corners. */
function canStep(grid: TileGrid, x: number, y: number, dx: number, dy: number): boolean {
  if (grid.isSolid(x + dx, y + dy)) return false;
  if (dx !== 0 && dy !== 0) return grid.isWalkable(x + dx, y) && grid.isWalkable(x, y + dy);
  return true;
}

/**
 * A* on the tile grid, 8-directional without corner cutting, with stable tie-breaking.
 * Returns the tiles from start to goal (both included), or null if unreachable.
 */
export function findPath(
  grid: TileGrid,
  start: Tile,
  goal: Tile,
  maxExpanded = 20_000,
): Tile[] | null {
  const [sx, sy] = start;
  const [gx, gy] = goal;
  if (!grid.isWalkable(sx, sy) || !grid.isWalkable(gx, gy)) return null;
  if (sx === gx && sy === gy) return [[sx, sy]];

  const w = grid.width;
  const g = new Float64Array(w * grid.height).fill(Infinity);
  const parent = new Int32Array(w * grid.height).fill(-1);
  const closed = new Uint8Array(w * grid.height);
  const heap = new MinHeap<Node>(nodeLess);
  let seq = 0;
  const startI = grid.index(sx, sy);
  const goalI = grid.index(gx, gy);
  g[startI] = 0;
  const h0 = octile(gx - sx, gy - sy);
  heap.push({ i: startI, f: h0, h: h0, seq: seq++ });

  let expanded = 0;
  while (heap.size > 0) {
    const node = heap.pop() as Node;
    if (closed[node.i] === 1) continue;
    closed[node.i] = 1;
    if (node.i === goalI) {
      const path: Tile[] = [];
      for (let i = goalI; i !== -1; i = parent[i] ?? -1) path.push([i % w, Math.floor(i / w)]);
      return path.reverse();
    }
    if (++expanded > maxExpanded) return null;
    const x = node.i % w;
    const y = Math.floor(node.i / w);
    const gi = g[node.i] ?? Infinity;
    for (const [dx, dy, cost] of DIRS) {
      if (!canStep(grid, x, y, dx, dy)) continue;
      const ni = grid.index(x + dx, y + dy);
      if (closed[ni] === 1) continue;
      const ng = gi + cost;
      if (ng < (g[ni] ?? Infinity) - 1e-9) {
        g[ni] = ng;
        parent[ni] = node.i;
        const h = octile(gx - (x + dx), gy - (y + dy));
        heap.push({ i: ni, f: ng + h, h, seq: seq++ });
      }
    }
  }
  return null;
}

/**
 * Walking distance (in tiles) from start to goal through open tiles, or Infinity if it is
 * further than `maxDistance` or unreachable. Dijkstra, bounded by `maxDistance`.
 */
export function pathDistance(grid: TileGrid, start: Tile, goal: Tile, maxDistance: number): number {
  const [sx, sy] = start;
  const [gx, gy] = goal;
  if (!grid.isWalkable(sx, sy) || !grid.isWalkable(gx, gy)) return Infinity;
  if (sx === gx && sy === gy) return 0;
  const w = grid.width;
  const dist = new Map<number, number>();
  const heap = new MinHeap<{ i: number; d: number; seq: number }>((a, b) =>
    a.d !== b.d ? a.d < b.d : a.seq < b.seq,
  );
  let seq = 0;
  const startI = grid.index(sx, sy);
  const goalI = grid.index(gx, gy);
  dist.set(startI, 0);
  heap.push({ i: startI, d: 0, seq: seq++ });
  while (heap.size > 0) {
    const { i, d } = heap.pop() as { i: number; d: number };
    if (d > (dist.get(i) ?? Infinity)) continue;
    if (i === goalI) return d;
    if (d > maxDistance) return Infinity;
    const x = i % w;
    const y = Math.floor(i / w);
    for (const [dx, dy, cost] of DIRS) {
      if (!canStep(grid, x, y, dx, dy)) continue;
      const ni = grid.index(x + dx, y + dy);
      const nd = d + cost;
      if (nd <= maxDistance + 1 && nd < (dist.get(ni) ?? Infinity)) {
        dist.set(ni, nd);
        heap.push({ i: ni, d: nd, seq: seq++ });
      }
    }
  }
  return Infinity;
}
