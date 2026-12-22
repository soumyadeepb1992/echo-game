import type { ParsedLevel } from './level';
import { findPath, type Tile } from './pathfinding';

const tileOf = (p: { x: number; y: number }): Tile => [Math.floor(p.x), Math.floor(p.y)];

/**
 * Static checks every level must pass (spec 6): exit reachable, creature routes valid,
 * a twist and a par. Returns a list of problems (empty = valid).
 */
export function validateLevel(level: ParsedLevel): string[] {
  const { data, grid, start, exit } = level;
  const errors: string[] = [];
  if (data.twist.trim().length < 8) errors.push("twist must describe the level's surprise");
  if (!(data.par >= 1)) errors.push('par must be at least 1');
  if (!findPath(grid, tileOf(start), tileOf(exit)))
    errors.push('exit is not reachable from the start');
  if (data.botRoute.length === 0) errors.push('bot route is empty');

  data.creatures.forEach((c, i) => {
    const first = c.patrol[0];
    c.patrol.forEach(([x, y], j) => {
      if (!grid.isWalkable(x, y))
        errors.push(`creature ${i} patrol point ${j} (${x},${y}) is not floor`);
      else if (first && !findPath(grid, first, [x, y])) {
        errors.push(`creature ${i} patrol point ${j} (${x},${y}) is unreachable`);
      }
    });
    if (first && Math.hypot(first[0] + 0.5 - start.x, first[1] + 0.5 - start.y) < 4) {
      errors.push(`creature ${i} starts within 4 tiles of the player`);
    }
  });
  return errors;
}
