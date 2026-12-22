import type { TileGrid } from './grid';
import type { CreatureSpec } from './level';
import { findPath } from './pathfinding';
import type { Rng } from './rng';
import { TUNING } from './tuning';
import { tileCenter, type Vec2 } from './vec';

/**
 * The Listener (spec 4): patrols a fixed route; on hearing a noise it walks to the source,
 * searches for a while, then returns to its patrol. Blind: it reacts only to noise.
 */
export type ListenerMode = 'patrol' | 'alerted' | 'searching' | 'returning';

export interface CreatureState {
  readonly id: number;
  readonly kind: 'listener';
  x: number;
  y: number;
  mode: ListenerMode;
  readonly patrol: readonly Vec2[];
  patrolIndex: number;
  /** Remaining waypoints, nearest first. */
  path: Vec2[];
  searchCenter: Vec2 | null;
  searchTicks: number;
  stepAccum: number;
  readonly rng: Rng;
}

export interface CreatureStep {
  readonly x: number;
  readonly y: number;
  readonly alerted: boolean;
}

export function createListener(id: number, spec: CreatureSpec, rng: Rng): CreatureState {
  const patrol = spec.patrol.map(([tx, ty]) => tileCenter(tx, ty));
  const first = patrol[0] as Vec2;
  return {
    id,
    kind: 'listener',
    x: first.x,
    y: first.y,
    mode: 'patrol',
    patrol,
    patrolIndex: patrol.length > 1 ? 1 : 0,
    path: [],
    searchCenter: null,
    searchTicks: 0,
    stepAccum: 0,
    rng,
  };
}

/** Waypoints from the creature's tile to (x, y), ending exactly at (x, y). Empty if unreachable. */
function planPath(grid: TileGrid, c: CreatureState, x: number, y: number): Vec2[] {
  const tiles = findPath(grid, [Math.floor(c.x), Math.floor(c.y)], [Math.floor(x), Math.floor(y)]);
  if (!tiles) return [];
  const path = tiles.slice(1).map(([tx, ty]) => tileCenter(tx, ty));
  path.pop();
  path.push({ x, y });
  return path;
}

/** The creature heard a noise at (x, y). Returns true if this changed where it is heading. */
export function hearNoise(grid: TileGrid, c: CreatureState, x: number, y: number): boolean {
  const last = c.path[c.path.length - 1];
  if (c.mode === 'alerted' && last && Math.hypot(last.x - x, last.y - y) < 1) return false;
  const path = planPath(grid, c, x, y);
  if (path.length === 0 && Math.hypot(c.x - x, c.y - y) > 0.05) return false;
  c.mode = 'alerted';
  c.path = path;
  c.searchCenter = null;
  return true;
}

/** Moves along the path by up to `maxMove`; returns the distance moved. */
function follow(c: CreatureState, maxMove: number): number {
  let remaining = maxMove;
  let moved = 0;
  while (remaining > 1e-9 && c.path.length > 0) {
    const next = c.path[0] as Vec2;
    const d = Math.hypot(next.x - c.x, next.y - c.y);
    if (d <= remaining) {
      c.x = next.x;
      c.y = next.y;
      remaining -= d;
      moved += d;
      c.path.shift();
    } else {
      c.x += ((next.x - c.x) / d) * remaining;
      c.y += ((next.y - c.y) / d) * remaining;
      moved += remaining;
      remaining = 0;
    }
  }
  return moved;
}

function pickSearchSpot(grid: TileGrid, c: CreatureState): void {
  const center = c.searchCenter ?? { x: c.x, y: c.y };
  const r = TUNING.listener.searchRadius;
  for (let attempt = 0; attempt < 8; attempt++) {
    const tx = Math.floor(center.x) + c.rng.int(-r, r + 1);
    const ty = Math.floor(center.y) + c.rng.int(-r, r + 1);
    if (!grid.isWalkable(tx, ty)) continue;
    const spot = tileCenter(tx, ty);
    const path = planPath(grid, c, spot.x, spot.y);
    if (path.length > 0) {
      c.path = path;
      return;
    }
  }
}

/** One simulation tick. Calls `onStep` for each creature footstep (for ripples and sound). */
export function updateListener(
  grid: TileGrid,
  c: CreatureState,
  dt: number,
  onStep: (step: CreatureStep) => void,
): void {
  const T = TUNING.listener;
  let speed: number = T.patrolSpeed;

  switch (c.mode) {
    case 'patrol': {
      if (c.path.length === 0) {
        const target = c.patrol[c.patrolIndex] as Vec2;
        if (Math.hypot(target.x - c.x, target.y - c.y) < 0.05) {
          c.patrolIndex = (c.patrolIndex + 1) % c.patrol.length;
        }
        const next = c.patrol[c.patrolIndex] as Vec2;
        c.path = planPath(grid, c, next.x, next.y);
      }
      break;
    }
    case 'alerted': {
      speed = T.chaseSpeed;
      if (c.path.length === 0) {
        c.mode = 'searching';
        c.searchTicks = T.searchTicks;
        c.searchCenter = { x: c.x, y: c.y };
      }
      break;
    }
    case 'searching': {
      speed = T.searchSpeed;
      c.searchTicks--;
      if (c.searchTicks <= 0) {
        c.mode = 'returning';
        const back = c.patrol[c.patrolIndex] as Vec2;
        c.path = planPath(grid, c, back.x, back.y);
      } else if (c.path.length === 0) {
        pickSearchSpot(grid, c);
      }
      break;
    }
    case 'returning': {
      if (c.path.length === 0) c.mode = 'patrol';
      break;
    }
  }

  const moved = follow(c, speed * dt);
  c.stepAccum += moved;
  if (c.stepAccum >= T.stride) {
    c.stepAccum -= T.stride;
    onStep({ x: c.x, y: c.y, alerted: c.mode === 'alerted' });
  }
}
