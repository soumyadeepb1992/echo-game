import { TileGrid } from './grid';
import { tileCenter, type Vec2 } from './vec';

/**
 * Level file format (JSON in src/levels), spec 6. Tile legend:
 *   '#' wall · '.' floor · 'P' player start · 'E' exit
 *   '~' water (loud steps) · 'h' hiding alcove · 'C' crystal wall (reflects pulses)
 *   'D' door (opened by a lever) · 'X' locked door (opened with a key)
 *   'm' glow moss · 'o' echo stone · 'k' key · 'f' firefly · 'c' checkpoint beacon
 *   'l' lever (its doors are listed in `levers`)
 */
export type CreatureKind = 'listener' | 'sleeper' | 'stalker' | 'mimic';
export const CREATURE_KINDS: readonly CreatureKind[] = ['listener', 'sleeper', 'stalker', 'mimic'];

export type TileXY = readonly [number, number];

export interface CreatureSpec {
  readonly kind: CreatureKind;
  /**
   * Patrol waypoints as tile coordinates; the creature starts at the first. Sleepers and
   * Stalkers use only the first point (where they lie or wait).
   */
  readonly patrol: readonly TileXY[];
}

export interface LeverSpec {
  readonly at: TileXY;
  readonly doors: readonly TileXY[];
}

/** A rising flood (spec 5): everything below the waterline is lost. Rows per second. */
export interface FloodSpec {
  /** The first row the water fills; it rises towards row 0. */
  readonly fromRow: number;
  readonly rowsPerSecond: number;
  /** Seconds before the water starts to rise (and after each restart). */
  readonly delaySeconds: number;
}

export type BotPace = 'sneak' | 'walk' | 'run';

/** One instruction of a scripted bot route (spec 6): every level ships with one. */
export type BotStep =
  /** `find`: walk there along the shortest dry path (the bot avoids water); else a straight line. */
  | { readonly do: 'goto'; readonly to: TileXY; readonly pace?: BotPace; readonly find?: boolean }
  | { readonly do: 'ping'; readonly charge?: number }
  | { readonly do: 'throw'; readonly to: TileXY }
  | { readonly do: 'wait'; readonly ticks: number };

export interface LevelData {
  readonly id: string;
  readonly name: string;
  /** The one new surprise this level introduces (spec 1.1, 6). */
  readonly twist: string;
  readonly par: number;
  readonly tiles: readonly string[];
  readonly creatures: readonly CreatureSpec[];
  readonly levers?: readonly LeverSpec[];
  readonly flood?: FloodSpec;
  /** A one-line tip shown at the start (players' text; localised from milestone 6). */
  readonly hint?: string;
  /** Echo stones the player starts with (spec 5). */
  readonly startStones?: number;
  /** Sound carries this many times further (noises and pings); default 1. */
  readonly echo?: number;
  /** A strict limit: after this many pings the sonar stays silent (spec 6, "Silent Path"). */
  readonly pingLimit?: number;
  readonly botRoute: readonly BotStep[];
}

export type ItemKind = 'stone' | 'key' | 'firefly';

export interface LevelItem {
  readonly id: number;
  readonly kind: ItemKind;
  readonly tx: number;
  readonly ty: number;
}

export interface ParsedLevel {
  readonly data: LevelData;
  /** The pristine grid. A Simulation works on its own copy (doors open). */
  readonly grid: TileGrid;
  readonly start: Vec2;
  readonly exit: Vec2;
  readonly items: readonly LevelItem[];
  readonly moss: readonly TileXY[];
  readonly checkpoints: readonly TileXY[];
  readonly levers: readonly LeverSpec[];
  readonly lockedDoors: readonly TileXY[];
  readonly doors: readonly TileXY[];
}

const KNOWN = new Set(['#', '.', 'P', 'E', '~', 'h', 'C', 'D', 'X', 'm', 'o', 'k', 'f', 'c', 'l']);
const ITEM_CHARS: Readonly<Record<string, ItemKind>> = { o: 'stone', k: 'key', f: 'firefly' };

function fail(id: string, message: string): never {
  throw new Error(`Level "${id}": ${message}`);
}

export const isTile = (v: unknown): v is [number, number] =>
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
  if (o.levers !== undefined && !Array.isArray(o.levers)) fail(id, 'levers must be a list');
  if (o.hint !== undefined && typeof o.hint !== 'string') fail(id, 'hint must be text');
  if (o.startStones !== undefined && !Number.isInteger(o.startStones))
    fail(id, 'startStones must be a whole number');
  if (o.echo !== undefined && !(typeof o.echo === 'number' && o.echo >= 1 && o.echo <= 3))
    fail(id, 'echo must be a number from 1 to 3');
  if (o.pingLimit !== undefined && !(Number.isInteger(o.pingLimit) && (o.pingLimit as number) >= 1))
    fail(id, 'pingLimit must be a whole number, at least 1');

  const tiles = o.tiles;
  let start: Vec2 | null = null;
  let exit: Vec2 | null = null;
  const items: LevelItem[] = [];
  const moss: TileXY[] = [];
  const checkpoints: TileXY[] = [];
  const leverTiles: TileXY[] = [];
  const lockedDoors: TileXY[] = [];
  const doors: TileXY[] = [];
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
      const item = ITEM_CHARS[ch];
      if (item) items.push({ id: items.length, kind: item, tx: x, ty: y });
      if (ch === 'm') moss.push([x, y]);
      if (ch === 'c') checkpoints.push([x, y]);
      if (ch === 'l') leverTiles.push([x, y]);
      if (ch === 'X') lockedDoors.push([x, y]);
      if (ch === 'D') doors.push([x, y]);
    }
  }
  if (!start) fail(id, 'no start (P)');
  if (!exit) fail(id, 'no exit (E)');

  for (const c of o.creatures as unknown[]) {
    const spec = c as Partial<CreatureSpec>;
    if (!CREATURE_KINDS.includes(spec.kind as CreatureKind))
      fail(id, `unknown creature kind ${String(spec.kind)}`);
    if (!Array.isArray(spec.patrol) || spec.patrol.length === 0 || !spec.patrol.every(isTile)) {
      fail(id, 'creature patrol must be a non-empty list of [x, y] tiles');
    }
  }
  const levers = (o.levers ?? []) as unknown[];
  for (const l of levers) {
    const spec = l as Partial<LeverSpec>;
    if (!isTile(spec.at) || !Array.isArray(spec.doors) || !spec.doors.every(isTile))
      fail(id, 'a lever needs "at": [x, y] and "doors": [[x, y], ...]');
  }
  if (o.flood !== undefined) {
    const f = o.flood as Partial<FloodSpec>;
    if (
      typeof f.fromRow !== 'number' ||
      typeof f.rowsPerSecond !== 'number' ||
      typeof f.delaySeconds !== 'number'
    )
      fail(id, 'flood needs fromRow, rowsPerSecond and delaySeconds');
  }
  for (const s of o.botRoute as unknown[]) {
    const step = s as Partial<{ do: string; to: unknown; ticks: unknown }>;
    if ((step.do === 'goto' || step.do === 'throw') && isTile(step.to)) continue;
    if (step.do === 'ping') continue;
    if (step.do === 'wait' && typeof step.ticks === 'number') continue;
    fail(id, `bad bot step ${JSON.stringify(s)}`);
  }

  return {
    data: o as LevelData,
    grid: TileGrid.fromRows(tiles),
    start,
    exit,
    items,
    moss,
    checkpoints,
    levers: levers as LeverSpec[],
    lockedDoors,
    doors,
  };
}
