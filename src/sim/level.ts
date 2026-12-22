import { TileGrid } from './grid';
import { tileCenter, type Vec2 } from './vec';

/**
 * Level file format (JSON in src/levels). Tile legend:
 *   '#' wall · '.' floor · 'P' player start · 'E' exit
 */
export type CreatureKind = 'listener';

export interface CreatureSpec {
  readonly kind: CreatureKind;
  /** Patrol waypoints as tile coordinates; the creature starts at the first. */
  readonly patrol: readonly (readonly [number, number])[];
}

export type BotPace = 'sneak' | 'walk' | 'run';

/** One instruction of a scripted bot route (spec 6): every level ships with one. */
export type BotStep =
  | { readonly do: 'goto'; readonly to: readonly [number, number]; readonly pace?: BotPace }
  | { readonly do: 'ping'; readonly charge?: number }
  | { readonly do: 'wait'; readonly ticks: number };

export interface LevelData {
  readonly id: string;
  readonly name: string;
  /** The one new surprise this level introduces (spec 1.1, 6). */
  readonly twist: string;
  readonly par: number;
  readonly tiles: readonly string[];
  readonly creatures: readonly CreatureSpec[];
  readonly botRoute: readonly BotStep[];
}

export interface ParsedLevel {
  readonly data: LevelData;
  readonly grid: TileGrid;
  readonly start: Vec2;
  readonly exit: Vec2;
}

const KNOWN = new Set(['#', '.', 'P', 'E']);

function fail(id: string, message: string): never {
  throw new Error(`Level "${id}": ${message}`);
}

const isTile = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n));

/** Checks the shape of untrusted level JSON and builds the grid. Throws with a clear message. */
export function parseLevel(raw: unknown): ParsedLevel {
  const o = raw as Partial<Record<keyof LevelData, unknown>>;
  const id = typeof o.id === 'string' ? o.id : '?';
  if (typeof o.id !== 'string' || o.id === '') fail(id, 'missing id');
  if (typeof o.name !== 'string') fail(id, 'missing name');
  if (typeof o.twist !== 'string') fail(id, 'missing twist');
  if (typeof o.par !== 'number') fail(id, 'missing par');
  if (!Array.isArray(o.tiles) || !o.tiles.every((r) => typeof r === 'string'))
    fail(id, 'bad tiles');
  if (!Array.isArray(o.creatures)) fail(id, 'missing creatures');
  if (!Array.isArray(o.botRoute)) fail(id, 'missing botRoute');

  const tiles = o.tiles;
  let start: Vec2 | null = null;
  let exit: Vec2 | null = null;
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y] ?? '';
    for (let x = 0; x < row.length; x++) {
      const ch = row[x] ?? '#';
      if (!KNOWN.has(ch)) fail(id, `unknown tile '${ch}' at ${x},${y}`);
      if (ch === 'P') {
        if (start) fail(id, 'more than one start (P)');
        start = tileCenter(x, y);
      }
      if (ch === 'E') {
        if (exit) fail(id, 'more than one exit (E)');
        exit = tileCenter(x, y);
      }
    }
  }
  if (!start) fail(id, 'no start (P)');
  if (!exit) fail(id, 'no exit (E)');

  for (const c of o.creatures as unknown[]) {
    const spec = c as Partial<CreatureSpec>;
    if (spec.kind !== 'listener') fail(id, `unknown creature kind ${String(spec.kind)}`);
    if (!Array.isArray(spec.patrol) || spec.patrol.length === 0 || !spec.patrol.every(isTile)) {
      fail(id, 'creature patrol must be a non-empty list of [x, y] tiles');
    }
  }
  for (const s of o.botRoute as unknown[]) {
    const step = s as Partial<{ do: string; to: unknown; ticks: unknown }>;
    if (step.do === 'goto' && isTile(step.to)) continue;
    if (step.do === 'ping') continue;
    if (step.do === 'wait' && typeof step.ticks === 'number') continue;
    fail(id, `bad bot step ${JSON.stringify(s)}`);
  }

  return {
    data: o as LevelData,
    grid: TileGrid.fromRows(tiles),
    start,
    exit,
  };
}
