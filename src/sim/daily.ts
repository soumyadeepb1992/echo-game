import { runBotRoute } from './bot';
import { TICK_RATE } from './fixedTimestep';
import {
  parseLevel,
  type BotStep,
  type CreatureSpec,
  type ParsedLevel,
  type TileXY,
} from './level';
import { Rng } from './rng';
import { validateLevel } from './validate';

/**
 * Daily Dive (spec 6.1): one generated level per UTC day, the same for every player. The level is
 * a stack of rooms from the start (bottom) to the exit (top); each room is one challenge the
 * generator knows how to make fair, and the generator writes the bot route for it as it goes.
 * A candidate only ships after the bot finishes it on several seeds with all three fireflies;
 * otherwise the next candidate for the same day is tried, so the result is still one level a day.
 */

export type DailyTwist =
  'sleepers' | 'flooded' | 'guards' | 'mimic' | 'silent' | 'dark' | 'exitSleepers' | 'crystal';

export const DAILY_TWISTS: readonly DailyTwist[] = [
  'sleepers',
  'flooded',
  'guards',
  'mimic',
  'silent',
  'dark',
  'exitSleepers',
  'crystal',
];

export interface DailyDive {
  /** UTC date, "YYYY-MM-DD". */
  readonly day: string;
  readonly twist: DailyTwist;
  readonly level: ParsedLevel;
  /** Which candidate of the day passed (0 = the first); for tests and diagnostics. */
  readonly attempt: number;
  /** The bot's time for the level, in seconds. */
  readonly botSeconds: number;
}

/** Simulation seeds the bot must escape on before a candidate ships (the game plays the day). */
const CHECK_SEEDS = ['a', 'b', 'c', 'd'] as const;
/** The bot's time must fall in this range (a person takes about two to three times longer). */
export const DAILY_BOT_SECONDS = { min: 25, max: 110 } as const;
const MAX_ATTEMPTS = 40;

const W = 21;

/** "YYYY-MM-DD" for a time in milliseconds since 1970, in UTC (the day rolls over at 00:00 UTC). */
export function utcDay(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/** The day after `day` ("YYYY-MM-DD"). */
export function nextDay(day: string): string {
  return utcDay(Date.parse(`${day}T00:00:00Z`) + 86_400_000);
}

type Kind = 'cave' | 'sleepers' | 'water' | 'guard' | 'mimic';

interface Room {
  readonly kind: Kind;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** Where the path comes in (bottom row) and leaves (top row). */
  readonly inX: number;
  readonly outX: number;
}

/** Room sizes per kind: width and height ranges [min, max). */
const SIZE: Readonly<Record<Kind, readonly [number, number, number, number]>> = {
  cave: [7, 12, 4, 7],
  sleepers: [3, 4, 6, 10],
  water: [9, 14, 5, 8],
  guard: [13, 16, 4, 6],
  mimic: [7, 10, 5, 7],
};

class Builder {
  readonly cells: string[][];
  readonly creatures: CreatureSpec[] = [];
  readonly route: BotStep[] = [];
  /** Places where a firefly is safe to fetch, per room (start room first). */
  readonly fireflySpots: TileXY[][] = [];

  constructor(
    readonly h: number,
    readonly rng: Rng,
  ) {
    this.cells = Array.from({ length: h }, () => Array.from({ length: W }, () => '#'));
  }

  at(x: number, y: number): string {
    return this.cells[y]?.[x] ?? '#';
  }

  set(x: number, y: number, c: string): void {
    const row = this.cells[y];
    if (row && x > 0 && x < W - 1 && y > 0 && y < this.h - 1) row[x] = c;
  }

  rect(x0: number, y0: number, x1: number, y1: number, c: string): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, c);
  }

  goto(x: number, y: number, pace: 'sneak' | 'walk' = 'walk', find = true): void {
    this.route.push(
      find ? { do: 'goto', to: [x, y], pace, find } : { do: 'goto', to: [x, y], pace },
    );
  }
}

/** Builds one candidate level for `day`; may be unfair: the caller checks it with the bot. */
export function buildDailyCandidate(
  day: string,
  twist: DailyTwist,
  rng: Rng,
): Record<string, unknown> {
  // Which rooms, bottom to top.
  const pool: Kind[] = ['cave', 'sleepers', 'water', 'guard', 'mimic'];
  const count = rng.int(4, 6);
  const kinds: Kind[] = [];
  const must: Kind[] = [];
  if (twist === 'sleepers') must.push('sleepers', 'sleepers');
  if (twist === 'flooded') must.push('water', 'water');
  if (twist === 'guards') must.push('guard', 'guard');
  if (twist === 'mimic') must.push('mimic');
  if (twist === 'crystal') must.push('cave');
  kinds.push(...must);
  while (kinds.length < count) {
    const k = rng.pick(pool);
    if (twist === 'mimic' && k === 'mimic') continue;
    kinds.push(k);
  }
  rng.shuffle(kinds);
  // Somewhere safe for fireflies: at least one cave.
  // Added, not swapped in, so the twist's own rooms stay.
  if (!kinds.includes('cave')) kinds.splice(rng.int(0, kinds.length + 1), 0, 'cave');
  // Exit Sleepers: the last room is a quiet cave (a stone thrown next door would wake them).
  if (twist === 'exitSleepers') kinds[kinds.length - 1] = 'cave';

  // Sizes and vertical layout (y grows downwards; the start is at the bottom).
  const sizes = kinds.map((k) => {
    const [w0, w1, h0, h1] = SIZE[k];
    return [rng.int(w0, w1), rng.int(h0, h1)] as const;
  });
  const gap = 4; // corridor rows between rooms
  const exitRows = twist === 'exitSleepers' ? 6 : 3;
  const startH = 3;
  const height = 1 + exitRows + sizes.reduce((s, [, h]) => s + h + gap, 0) + startH + 2;
  const b = new Builder(height, rng);

  // Start room at the bottom.
  const sx0 = rng.int(3, W - 8);
  const sy1 = height - 2;
  const sy0 = sy1 - startH + 1;
  b.rect(sx0, sy0, sx0 + 4, sy1, '.');
  const start: TileXY = [sx0 + 2, sy1];
  b.set(start[0], start[1], 'P');
  const startOut = sx0 + rng.int(1, 4);
  b.fireflySpots.push([rng.pick([[sx0, sy0] as TileXY, [sx0 + 4, sy0] as TileXY])]);
  b.route.push({ do: 'ping' });

  // Rooms upwards.
  let prevOut = startOut;
  let prevTop = sy0;
  const rooms: Room[] = [];
  kinds.forEach((kind, i) => {
    const [w, h] = sizes[i] ?? [7, 5];
    const y1 = prevTop - gap - 1;
    const y0 = y1 - h + 1;
    const x0 = rng.int(1, W - 1 - w);
    const x1 = x0 + w - 1;
    const inX = kind === 'sleepers' ? x0 + 1 : rng.int(x0 + 1, x1);
    const outX =
      kind === 'sleepers'
        ? x0 + 1
        : kind === 'guard'
          ? Math.round((x0 + x1) / 2)
          : rng.int(x0 + 1, x1);
    // Corridor from the room below: up, across, up.
    const mid = prevTop - 2;
    b.rect(prevOut, mid, prevOut, prevTop - 1, '.');
    b.rect(Math.min(prevOut, inX), mid, Math.max(prevOut, inX), mid, '.');
    b.rect(inX, y1 + 1, inX, mid, '.');
    rooms.push({ kind, x0, y0, x1, y1, inX, outX });
    prevOut = outX;
    prevTop = y0;
  });
  // Exit corridor.
  const exitY = prevTop - exitRows;
  b.rect(prevOut, exitY + 1, prevOut, prevTop - 1, '.');
  b.set(prevOut, exitY, 'E');

  // A checkpoint beacon in the corridor halfway up.
  const half = rooms[Math.floor(rooms.length / 2) - 1];
  if (half) b.set(half.outX, half.y0 - 1, 'c');

  // Carve and furnish each room; the route walks them in order.
  for (const r of rooms) {
    const fill = r.kind === 'water' ? '~' : '.';
    b.rect(r.x0, r.y0, r.x1, r.y1, fill);
    // Ragged cave edges: knock a few corners back into rock.
    if (r.kind === 'cave' || r.kind === 'mimic') {
      for (const [cx, cy] of [
        [r.x0, r.y0],
        [r.x1, r.y0],
        [r.x0, r.y1],
        [r.x1, r.y1],
      ] as const) {
        if (cx !== r.inX && cx !== r.outX && rng.chance(0.5)) b.set(cx, cy, '#');
      }
    }
    b.goto(r.inX, r.y1 + 1, 'walk');
    switch (r.kind) {
      case 'cave':
      case 'mimic': {
        const spots: TileXY[] = [];
        for (const [cx, cy] of [
          [r.x0, r.y0 + 1],
          [r.x1, r.y0 + 1],
          [r.x0, r.y1 - 1],
          [r.x1, r.y1 - 1],
        ] as const) {
          if (b.at(cx, cy) === '.') spots.push([cx, cy]);
        }
        b.fireflySpots.push(spots);
        if (twist !== 'dark' && rng.chance(0.7))
          b.set(rng.pick([r.x0, r.x1]), r.y0 + Math.floor((r.y1 - r.y0) / 2), 'm');
        if (twist === 'crystal' || rng.chance(0.25)) {
          // Crystal along one side wall.
          // (Never the map's border: crystal there could not be placed.)
          const left = r.x0 - 1 > 0 && (r.x1 + 1 >= W - 1 || rng.chance(0.5));
          const side = left ? r.x0 - 1 : r.x1 + 1;
          for (let y = r.y0; y <= r.y1; y++) if (b.at(side, y) === '#') b.set(side, y, 'C');
        }
        if (r.kind === 'mimic') {
          // A dead-end pocket off one side, where the Mimic calls like the exit.
          const left = r.x0 > W - 1 - r.x1;
          const py = r.y0 + 1;
          const dir = left ? -1 : 1;
          const edge = left ? r.x0 : r.x1;
          b.rect(
            Math.min(edge + dir, edge + dir * 3),
            py,
            Math.max(edge + dir, edge + dir * 3),
            py,
            '.',
          );
          const pc = edge + dir * 4;
          b.rect(pc - 1, py - 1, pc + 1, py + 1, '.');
          b.creatures.push({
            kind: 'mimic',
            patrol: [
              [pc, py],
              [pc + dir, py - 1],
              [pc - dir, py + 1],
            ],
          });
        }
        b.route.push({ do: 'ping' });
        b.goto(r.outX, r.y0, 'walk');
        break;
      }
      case 'sleepers': {
        // A three-wide passage; Sleepers lie in its side columns. Sneak straight up the middle.
        const n = twist === 'sleepers' ? 2 : rng.int(1, 3);
        const ys = rng
          .shuffle(Array.from({ length: r.y1 - r.y0 - 1 }, (_, k) => r.y0 + 1 + k))
          .slice(0, n);
        ys.sort((a, c) => a - c);
        let last = -10;
        for (const y of ys) {
          if (y - last < 3) continue;
          b.creatures.push({ kind: 'sleeper', patrol: [[rng.pick([r.x0, r.x0 + 2]), y]] });
          last = y;
        }
        b.goto(r.inX, r.y1, 'sneak', false);
        b.goto(r.outX, r.y0, 'sneak', false);
        // Keep sneaking until out of earshot of a Sleeper by the top door.
        b.goto(r.outX, r.y0 - 2, 'sneak', false);
        break;
      }
      case 'water': {
        // A dry winding path from the way in to the way out.
        let x = r.inX;
        const dry: TileXY[] = [];
        for (let y = r.y1; y >= r.y0; y--) {
          const target = y === r.y0 ? r.outX : rng.int(r.x0, r.x1 + 1);
          const step = target > x ? 1 : -1;
          b.set(x, y, '.');
          dry.push([x, y]);
          while (x !== target) {
            x += step;
            b.set(x, y, '.');
            dry.push([x, y]);
          }
        }
        // A Sleeper on an island, at least 2.5 tiles from the dry path.
        const far: TileXY[] = [];
        for (let y = r.y0 + 1; y < r.y1; y++) {
          for (let xx = r.x0; xx <= r.x1; xx++) {
            const d = Math.min(...dry.map(([dx, dy]) => Math.hypot(dx - xx, dy - y)));
            if (d >= 2.5) far.push([xx, y]);
          }
        }
        if (far.length > 0) {
          const [ix, iy] = rng.pick(far);
          b.set(ix, iy, '.');
          b.creatures.push({ kind: 'sleeper', patrol: [[ix, iy]] });
        }
        b.goto(r.outX, r.y0, 'walk');
        break;
      }
      case 'guard': {
        // A Listener stands in the doorway; throw a stone into the far corner to move it.
        const post = r.outX;
        const pocketLeft = post - r.x0 >= r.x1 - post;
        const pocket: TileXY = [pocketLeft ? r.x0 : r.x1, r.y0];
        const stone: TileXY = [r.inX, r.y1];
        b.set(stone[0], stone[1], 'o');
        b.creatures.push({ kind: 'listener', patrol: [[post, r.y0]] });
        const throwFrom: TileXY = [post + (pocketLeft ? 1 : -1), Math.min(r.y1, r.y0 + 2)];
        b.goto(stone[0], stone[1], 'walk');
        b.goto(throwFrom[0], throwFrom[1], 'sneak');
        b.route.push({ do: 'throw', to: pocket });
        b.route.push({ do: 'wait', ticks: 50 });
        b.goto(post, r.y0, 'sneak');
        b.goto(post, r.y0 - 2, 'sneak');
        break;
      }
    }
  }

  // Two Sleepers flank the last stretch to the exit.
  if (twist === 'exitSleepers') {
    // Beside the 1-wide corridor, out of earshot of footsteps in the room below.
    const ey = exitY + 2;
    b.set(prevOut - 1, ey, '.');
    b.set(prevOut + 1, ey + 2, '.');
    b.creatures.push({ kind: 'sleeper', patrol: [[prevOut - 1, ey]] });
    b.creatures.push({ kind: 'sleeper', patrol: [[prevOut + 1, ey + 2]] });
    b.goto(prevOut, prevTop - 1, 'sneak');
    b.goto(prevOut, exitY, 'sneak', false);
  } else {
    b.goto(prevOut, exitY, 'walk');
  }

  // Three fireflies: one in the start room, two in the safest rooms.
  const spots = b.fireflySpots;
  const chosen: TileXY[] = [];
  const startSpot = spots[0]?.[0];
  if (startSpot) chosen.push(startSpot);
  const later = spots.slice(1).flat();
  rng.shuffle(later);
  for (const s of later) {
    if (chosen.length >= 3) break;
    if (!chosen.some((c) => c[0] === s[0] && c[1] === s[1])) chosen.push(s);
  }
  for (const [x, y] of chosen) b.set(x, y, 'f');
  // The bot fetches each firefly on the way: the start one first, the others in their rooms.
  const route = insertFireflies(b.route, chosen, rooms, start);

  const tiles = b.cells.map((row) => row.join(''));
  const pings = route.filter((s) => s.do === 'ping').length;
  const par = pings + 3;
  return {
    id: `daily-${day}`,
    name: 'Daily Dive',
    twist: TWIST_TEXT[twist],
    hint: TWIST_HINT[twist],
    par,
    ...(twist === 'silent' ? { pingLimit: par } : {}),
    tiles,
    creatures: b.creatures,
    botRoute: route,
  };
}

/** Puts a detour to each firefly into the route, in the room the firefly is in. */
function insertFireflies(
  route: readonly BotStep[],
  fireflies: readonly TileXY[],
  rooms: readonly Room[],
  start: TileXY,
): BotStep[] {
  const out: BotStep[] = [];
  const pending = [...fireflies];
  const take = (pred: (f: TileXY) => boolean): void => {
    for (let i = pending.length - 1; i >= 0; i--) {
      const f = pending[i] as TileXY;
      if (!pred(f)) continue;
      out.push({ do: 'goto', to: f, pace: 'walk', find: true });
      pending.splice(i, 1);
    }
  };
  // Start-room firefly right after the first ping.
  const startStep = route[0];
  if (startStep) out.push(startStep);
  take((f) => Math.abs(f[1] - start[1]) <= 3);
  let roomIndex = -1;
  for (let i = 1; i < route.length; i++) {
    const s = route[i] as BotStep;
    // Entering a room: its first step is the goto to just below the room.
    const r = rooms[roomIndex + 1];
    if (r && s.do === 'goto' && s.to[1] === r.y1 + 1 && s.to[0] === r.inX) {
      roomIndex++;
      out.push(s);
      if (r.kind === 'cave' || r.kind === 'mimic') {
        out.push({ do: 'goto', to: [r.inX, r.y1], pace: 'walk' });
        take((f) => f[0] >= r.x0 && f[0] <= r.x1 && f[1] >= r.y0 && f[1] <= r.y1);
      }
      continue;
    }
    out.push(s);
  }
  return out;
}

const TWIST_TEXT: Readonly<Record<DailyTwist, string>> = {
  sleepers: "Today's twist: Sleepers line the way. Sneak past every one.",
  flooded: "Today's twist: flooded caves. Find the dry paths, or splash and be heard.",
  guards: "Today's twist: two guards. One stone each to move them.",
  mimic: "Today's twist: a Mimic calls from the dark. Not every bell is the exit.",
  silent: "Today's twist: a strict ping limit. Make every ping count.",
  dark: "Today's twist: no glow moss anywhere. Your pings are the only light.",
  exitSleepers: "Today's twist: two Sleepers guard the exit.",
  crystal: "Today's twist: crystal caves. Your pings bounce off the walls.",
};

const TWIST_HINT: Readonly<Record<DailyTwist, string>> = {
  sleepers: 'Sleepers line the way.\nSneak past every one.',
  flooded: 'Flooded caves.\nFind the dry paths.',
  guards: 'Two guards today.\nOne stone each.',
  mimic: 'Not every bell is the exit.',
  silent: 'A strict ping limit today.\nMake every ping count.',
  dark: 'No glow moss today.\nYour pings are the only light.',
  exitSleepers: 'Two Sleepers guard the exit.',
  crystal: 'Crystal caves.\nYour pings bounce off the walls.',
};

/** A minimal level that is always fair, used if no candidate of the day passes (never so far). */
function fallback(day: string): Record<string, unknown> {
  return {
    id: `daily-${day}`,
    name: 'Daily Dive',
    twist: TWIST_TEXT.dark,
    hint: TWIST_HINT.dark,
    par: 4,
    tiles: [
      '#########',
      '####E####',
      '####.####',
      '#f.....f#',
      '#.......#',
      '####.####',
      '####.####',
      '###...###',
      '###.P.f##',
      '#########',
    ],
    creatures: [],
    botRoute: [
      { do: 'ping' },
      { do: 'goto', to: [6, 8], pace: 'walk', find: true },
      { do: 'goto', to: [1, 3], pace: 'walk', find: true },
      { do: 'goto', to: [7, 3], pace: 'walk', find: true },
      { do: 'goto', to: [4, 1], pace: 'walk', find: true },
    ],
  };
}

/** Does the bot escape with all fireflies, on the day's seed and a few more, in time? */
function check(level: ParsedLevel, day: string): number | null {
  if (validateLevel(level).length > 0) return null;
  let seconds = 0;
  for (const seed of [day, ...CHECK_SEEDS]) {
    const r = runBotRoute(level, seed);
    if (r.outcome !== 'escaped' || r.pings > level.data.par) return null;
    const flies = r.events.filter((e) => e.type === 'pickup' && e.kind === 'firefly').length;
    if (flies < 3) return null;
    seconds = Math.max(seconds, r.ticks / TICK_RATE);
  }
  if (seconds < DAILY_BOT_SECONDS.min || seconds > DAILY_BOT_SECONDS.max) return null;
  return seconds;
}

const cache = new Map<string, DailyDive>();

/** The Daily Dive for `day` ("YYYY-MM-DD"). Pure: the same day always gives the same level. */
export function dailyDive(day: string): DailyDive {
  const hit = cache.get(day);
  if (hit) return hit;
  const dayRng = new Rng(`daily:${day}`);
  const twist = dayRng.pick(DAILY_TWISTS);
  let result: DailyDive | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS && !result; attempt++) {
    const raw = buildDailyCandidate(day, twist, new Rng(`daily:${day}:${attempt}`));
    let level: ParsedLevel;
    try {
      level = parseLevel(raw);
    } catch {
      continue;
    }
    const seconds = check(level, day);
    if (seconds !== null) result = { day, twist, level, attempt, botSeconds: seconds };
  }
  if (!result) {
    const level = parseLevel(fallback(day));
    result = { day, twist: 'dark', level, attempt: -1, botSeconds: check(level, day) ?? 0 };
  }
  cache.set(day, result);
  return result;
}
