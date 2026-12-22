import type { TileGrid } from './grid';
import type { CreatureKind, CreatureSpec } from './level';
import type { Noise } from './noise';
import { findPath } from './pathfinding';
import type { Rng } from './rng';
import { TUNING } from './tuning';
import { tileCenter, type Vec2 } from './vec';

/**
 * The creatures (spec 4). All are blind: they react only to noise.
 *  - Listener: patrols; walks to a noise, searches, returns to its patrol.
 *  - Sleeper: dormant; a noise wakes it, it rushes there, searches, and falls asleep where it is.
 *  - Stalker: waits; once it hears you it follows your footstep trail (not stones), and gives up
 *    when the trail runs cold.
 *  - Mimic: a Listener that sends fake pings and imitates the exit's call, until a real pulse
 *    exposes it.
 */
export type CreatureMode =
  'patrol' | 'asleep' | 'idle' | 'alerted' | 'tracking' | 'searching' | 'returning';

export interface CreatureState {
  readonly id: number;
  readonly kind: CreatureKind;
  x: number;
  y: number;
  mode: CreatureMode;
  readonly patrol: readonly Vec2[];
  patrolIndex: number;
  /** Remaining waypoints, nearest first. */
  path: Vec2[];
  searchCenter: Vec2 | null;
  searchTicks: number;
  stepAccum: number;
  /** Ticks to the next breath (Sleeper), fake ping (Mimic). */
  timer: number;
  /** Ticks to the next exit-like call (Mimic). */
  callTimer: number;
  /** Stalker: sequence number of the newest trail point it has reached. */
  trailSeq: number;
  /** Mimic: a real pulse has shown what it is. */
  exposed: boolean;
  readonly rng: Rng;
}

/** A recent noise the player made (spec 4, Stalker). */
export interface TrailPoint {
  readonly x: number;
  readonly y: number;
  readonly seq: number;
  readonly tick: number;
}

export type CreatureEvent =
  | { readonly type: 'step'; readonly x: number; readonly y: number; readonly alerted: boolean }
  | { readonly type: 'breath'; readonly x: number; readonly y: number }
  | { readonly type: 'fake-ping'; readonly x: number; readonly y: number }
  | { readonly type: 'call'; readonly x: number; readonly y: number };

export interface CreatureContext {
  readonly trail: readonly TrailPoint[];
  readonly emit: (e: CreatureEvent) => void;
}

const SPEC = TUNING.creatures;

export function createCreature(id: number, spec: CreatureSpec, rng: Rng): CreatureState {
  const patrol = spec.patrol.map(([tx, ty]) => tileCenter(tx, ty));
  const first = patrol[0] as Vec2;
  const mode: CreatureMode =
    spec.kind === 'sleeper'
      ? 'asleep'
      : spec.kind === 'stalker' && patrol.length === 1
        ? 'idle'
        : 'patrol';
  return {
    id,
    kind: spec.kind,
    x: first.x,
    y: first.y,
    mode,
    patrol,
    patrolIndex: patrol.length > 1 ? 1 : 0,
    path: [],
    searchCenter: null,
    searchTicks: 0,
    stepAccum: 0,
    timer:
      spec.kind === 'mimic'
        ? rng.int(SPEC.mimic.fakePingMin, SPEC.mimic.fakePingMax)
        : rng.int(0, SPEC.sleeper.breathTicks),
    callTimer: rng.int(0, SPEC.mimic.callTicks),
    trailSeq: -1,
    exposed: false,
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

const PLAYER_SOURCES = new Set<Noise['source']>(['step', 'splash', 'ping', 'lever', 'unlock']);

/** The creature heard `noise`. Returns true if this changed where it is heading. */
export function hearNoise(grid: TileGrid, c: CreatureState, noise: Noise): boolean {
  const { x, y } = noise;
  if (c.kind === 'stalker') {
    // Only the player's own noises put it on the trail; decoys don't fool it.
    if (!PLAYER_SOURCES.has(noise.source)) return false;
    if (c.mode === 'tracking') {
      return false; // already following the trail, which includes this noise
    }
    const path = planPath(grid, c, x, y);
    if (path.length === 0 && Math.hypot(c.x - x, c.y - y) > 0.05) return false;
    c.mode = 'tracking';
    c.path = path;
    c.trailSeq = noise.seq ?? -1;
    c.searchCenter = null;
    return true;
  }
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
  const r = SPEC.searchRadius;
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

function startSearch(c: CreatureState): void {
  c.mode = 'searching';
  c.searchTicks = SPEC.searchTicks;
  c.searchCenter = { x: c.x, y: c.y };
  c.path = [];
}

function endSearch(grid: TileGrid, c: CreatureState): void {
  c.searchCenter = null;
  c.path = [];
  if (c.kind === 'sleeper') {
    c.mode = 'asleep'; // falls asleep where it stands
    c.timer = SPEC.sleeper.breathTicks;
    return;
  }
  c.mode = 'returning';
  const back = c.patrol[c.patrolIndex] as Vec2;
  c.path = planPath(grid, c, back.x, back.y);
}

/** The next trail point to follow: the oldest one newer than what the Stalker has reached. */
function nextTrailPoint(c: CreatureState, trail: readonly TrailPoint[]): TrailPoint | null {
  let best: TrailPoint | null = null;
  for (const p of trail) {
    if (p.seq <= c.trailSeq) continue;
    // Skip points it's already standing on.
    if (Math.hypot(p.x - c.x, p.y - c.y) < 0.6) {
      c.trailSeq = p.seq;
      continue;
    }
    best = p;
    break;
  }
  return best;
}

/** Speed for the creature's kind and mode, in tiles per second. */
export function creatureSpeed(c: CreatureState): number {
  const s = SPEC[c.kind];
  switch (c.mode) {
    case 'asleep':
    case 'idle':
      return 0;
    case 'alerted':
      return s.chaseSpeed;
    case 'tracking':
      return SPEC.stalker.trackSpeed;
    case 'searching':
      return s.searchSpeed;
    default:
      return s.patrolSpeed;
  }
}

/** One simulation tick for one creature. */
export function updateCreature(
  grid: TileGrid,
  c: CreatureState,
  dt: number,
  ctx: CreatureContext,
): void {
  switch (c.mode) {
    case 'asleep':
      if (--c.timer <= 0) {
        c.timer = SPEC.sleeper.breathTicks + c.rng.int(-20, 21);
        ctx.emit({ type: 'breath', x: c.x, y: c.y });
      }
      return;
    case 'idle':
      return;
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
    case 'alerted':
      if (c.path.length === 0) startSearch(c);
      break;
    case 'tracking':
      if (c.path.length === 0) {
        const next = nextTrailPoint(c, ctx.trail);
        if (next) {
          c.trailSeq = next.seq;
          c.path = planPath(grid, c, next.x, next.y);
        } else {
          startSearch(c); // the trail has gone cold
        }
      }
      break;
    case 'searching':
      if (--c.searchTicks <= 0) endSearch(grid, c);
      else if (c.path.length === 0) pickSearchSpot(grid, c);
      break;
    case 'returning':
      if (c.path.length === 0)
        c.mode = c.kind === 'stalker' && c.patrol.length === 1 ? 'idle' : 'patrol';
      break;
  }

  if (c.kind === 'mimic' && !c.exposed) {
    if (--c.timer <= 0) {
      c.timer = c.rng.int(SPEC.mimic.fakePingMin, SPEC.mimic.fakePingMax);
      ctx.emit({ type: 'fake-ping', x: c.x, y: c.y });
    }
    if (--c.callTimer <= 0) {
      c.callTimer = SPEC.mimic.callTicks;
      ctx.emit({ type: 'call', x: c.x, y: c.y });
    }
  }

  const moved = follow(c, creatureSpeed(c) * dt);
  c.stepAccum += moved;
  const stride = SPEC[c.kind].stride;
  if (c.stepAccum >= stride) {
    c.stepAccum -= stride;
    ctx.emit({
      type: 'step',
      x: c.x,
      y: c.y,
      alerted: c.mode === 'alerted' || c.mode === 'tracking',
    });
  }
}
