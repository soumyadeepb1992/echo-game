import type { TileGrid } from './grid';
import { pathDistance } from './pathfinding';
import { wallsBetween } from './raycast';

export type NoiseSource = 'step' | 'splash' | 'ping' | 'stone' | 'lever' | 'unlock';

/** Something the creatures may hear: spec 3.3. Radius is in tiles. */
export interface Noise {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly source: NoiseSource;
  /** Trail sequence number, for the player's own noises (the Stalker follows them). */
  readonly seq?: number;
}

/**
 * Can a listener at (lx, ly) hear `noise`? Sound is heard if
 *  - the straight line is open and within the radius, or
 *  - it can travel round the walls (walking distance) within the radius, or
 *  - it goes through walls, each one halving the effective radius (spec 3.3).
 */
export function canHear(grid: TileGrid, noise: Noise, lx: number, ly: number): boolean {
  const straight = Math.hypot(lx - noise.x, ly - noise.y);
  if (straight > noise.radius) return false;
  const walls = wallsBetween(grid, noise.x, noise.y, lx, ly);
  if (walls === 0) return true;
  if (straight <= noise.radius / 2 ** walls) return true;
  const around = pathDistance(
    grid,
    [Math.floor(noise.x), Math.floor(noise.y)],
    [Math.floor(lx), Math.floor(ly)],
    noise.radius,
  );
  return around <= noise.radius;
}
