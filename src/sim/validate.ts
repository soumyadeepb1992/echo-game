import { Tile } from './grid';
import type { ParsedLevel, TileXY } from './level';
import { findPath, type Tile as TilePos } from './pathfinding';

const tileOf = (p: { x: number; y: number }): TilePos => [Math.floor(p.x), Math.floor(p.y)];
const same = (a: TileXY, b: TileXY): boolean => a[0] === b[0] && a[1] === b[1];

/**
 * Static checks every level must pass (spec 6): a twist and a par; exit and every firefly
 * reachable (with all doors open); levers, doors, keys and creature routes valid; checkpoints on
 * walkable tiles. Returns a list of problems (empty = valid).
 */
export function validateLevel(level: ParsedLevel): string[] {
  const { data, start, exit } = level;
  const errors: string[] = [];
  if (data.twist.trim().length < 8) errors.push("twist must describe the level's surprise");
  if (!(data.par >= 1)) errors.push('par must be at least 1');
  if (data.botRoute.length === 0) errors.push('bot route is empty');

  // Reachability is checked with every door open: the bot route proves the order works.
  const open = level.grid.clone();
  for (const [x, y] of [...level.doors, ...level.lockedDoors]) open.setSolid(x, y, false);
  const from = tileOf(start);
  if (!findPath(open, from, tileOf(exit))) errors.push('exit is not reachable from the start');
  for (const item of level.items) {
    if (!findPath(open, from, [item.tx, item.ty]))
      errors.push(`${item.kind} at ${item.tx},${item.ty} is unreachable`);
  }
  level.checkpoints.forEach(([x, y]) => {
    if (!open.isWalkable(x, y)) errors.push(`checkpoint ${x},${y} is not walkable`);
    else if (!findPath(open, from, [x, y])) errors.push(`checkpoint ${x},${y} is unreachable`);
  });

  // Levers: one entry per lever tile, each linked to doors; every door has a lever.
  const leverTiles: TileXY[] = [];
  data.tiles.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === 'l') leverTiles.push([x, y]);
  });
  for (const t of leverTiles) {
    if (!level.levers.some((l) => same(l.at, t)))
      errors.push(`lever ${t[0]},${t[1]} has no entry in "levers"`);
  }
  level.levers.forEach((l, i) => {
    if (!leverTiles.some((t) => same(t, l.at))) errors.push(`lever ${i} is not on an 'l' tile`);
    if (l.doors.length === 0) errors.push(`lever ${i} opens no doors`);
    for (const d of l.doors) {
      if (level.grid.tileAt(d[0], d[1]) !== Tile.Door)
        errors.push(`lever ${i} links ${d[0]},${d[1]}, which is not a door ('D')`);
    }
  });
  for (const d of level.doors) {
    if (!level.levers.some((l) => l.doors.some((x) => same(x, d))))
      errors.push(`door ${d[0]},${d[1]} has no lever`);
  }
  const keys = level.items.filter((i) => i.kind === 'key').length;
  if (keys < level.lockedDoors.length)
    errors.push(`${level.lockedDoors.length} locked doors but only ${keys} keys`);

  const flood = data.flood;
  if (flood) {
    if (flood.fromRow <= tileOf(exit)[1]) errors.push('the flood starts above the exit');
    if (flood.rowsPerSecond <= 0) errors.push('the flood must rise');
  }

  data.creatures.forEach((c, i) => {
    const first = c.patrol[0];
    c.patrol.forEach(([x, y], j) => {
      if (!level.grid.isWalkable(x, y))
        errors.push(`creature ${i} patrol point ${j} (${x},${y}) is not floor`);
      else if (first && !findPath(open, first, [x, y])) {
        errors.push(`creature ${i} patrol point ${j} (${x},${y}) is unreachable`);
      }
    });
    if (first && Math.hypot(first[0] + 0.5 - start.x, first[1] + 0.5 - start.y) < 4) {
      errors.push(`creature ${i} starts within 4 tiles of the player`);
    }
  });
  return errors;
}

/** Problems across a whole set of levels: unique ids and unique twists (spec 6). */
export function validateLevelSet(levels: readonly ParsedLevel[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const twists = new Set<string>();
  for (const l of levels) {
    if (ids.has(l.data.id)) errors.push(`duplicate id ${l.data.id}`);
    if (twists.has(l.data.twist)) errors.push(`duplicate twist in ${l.data.id}`);
    ids.add(l.data.id);
    twists.add(l.data.twist);
  }
  return errors;
}
