import { TICK_RATE } from './fixedTimestep';
import { Tile, type TileGrid } from './grid';
import { MinHeap } from './heap';
import type { BotPace, BotStep, ParsedLevel, TileXY } from './level';
import { NO_INPUT, Simulation, type SimEvent, type TickInput } from './simulation';
import type { Seed } from './rng';

/** Joystick magnitude the bot uses for each pace (see TUNING.player thresholds). */
const PACE_MAGNITUDE: Record<BotPace, number> = { sneak: 0.35, walk: 0.65, run: 1 };
const ARRIVE = 0.12;
/** Waypoints along a found path only need to be passed near. */
const ARRIVE_VIA = 0.35;
/** The bot's path finder treats a water tile as this many dry ones (water is loud). */
const WATER_COST = 8;

/**
 * Shortest path for the bot from tile to tile (8 directions, no corner cutting), avoiding
 * water where it can. Returns the tile centres to walk through after the start, or null.
 */
export function botPath(
  grid: TileGrid,
  from: TileXY,
  to: TileXY,
): { x: number; y: number }[] | null {
  const w = grid.width;
  const idx = (x: number, y: number): number => y * w + x;
  const start = idx(from[0], from[1]);
  const goal = idx(to[0], to[1]);
  if (!grid.isWalkable(to[0], to[1])) return null;
  const dist = new Map<number, number>([[start, 0]]);
  const prev = new Map<number, number>();
  let seq = 0;
  const heap = new MinHeap<{ i: number; d: number; s: number }>((a, b) =>
    a.d !== b.d ? a.d < b.d : a.s < b.s,
  );
  heap.push({ i: start, d: 0, s: seq++ });
  while (heap.size > 0) {
    const cur = heap.pop();
    if (!cur) break;
    if (cur.d > (dist.get(cur.i) ?? Infinity)) continue;
    if (cur.i === goal) break;
    const cx = cur.i % w;
    const cy = Math.floor(cur.i / w);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!grid.isWalkable(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!grid.isWalkable(cx + dx, cy) || !grid.isWalkable(cx, cy + dy)))
        continue;
      const step =
        (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1) *
        (grid.tileAt(nx, ny) === Tile.Water ? WATER_COST : 1);
      const nd = cur.d + step;
      const ni = idx(nx, ny);
      if (nd < (dist.get(ni) ?? Infinity)) {
        dist.set(ni, nd);
        prev.set(ni, cur.i);
        heap.push({ i: ni, d: nd, s: seq++ });
      }
    }
  }
  if (!dist.has(goal)) return null;
  const tiles: number[] = [];
  for (let i: number | undefined = goal; i !== undefined && i !== start; i = prev.get(i))
    tiles.push(i);
  return tiles.reverse().map((i) => ({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 }));
}
const STUCK_TICKS = 3 * TICK_RATE;

/**
 * Plays a scripted route (spec 6) by turning it into per-tick inputs. Used by tests to prove
 * every level is completable, and later for attract mode and store captures.
 */
export class BotDriver {
  private index = 0;
  private waitLeft = -1;
  private bestDist = Infinity;
  private sinceProgress = 0;
  /** Remaining waypoints of a `find` step. */
  private via: { x: number; y: number }[] | null = null;
  stuck = false;

  constructor(private readonly route: readonly BotStep[]) {}

  get finished(): boolean {
    return this.index >= this.route.length;
  }

  get stepIndex(): number {
    return this.index;
  }

  nextInput(sim: Simulation): TickInput {
    for (let guard = 0; guard < this.route.length + 1; guard++) {
      const step = this.route[this.index];
      if (!step) return NO_INPUT;
      switch (step.do) {
        case 'ping':
          if (sim.pingCooldown > 0) return NO_INPUT; // wait for the cooldown
          this.advance();
          return { ...NO_INPUT, ping: { charge: step.charge ?? 0 } };
        case 'throw':
          this.advance();
          return { ...NO_INPUT, throw: { x: step.to[0] + 0.5, y: step.to[1] + 0.5 } };
        case 'wait':
          if (this.waitLeft < 0) this.waitLeft = step.ticks;
          if (this.waitLeft-- > 0) return NO_INPUT;
          this.advance();
          continue;
        case 'goto': {
          if (step.find && this.via === null) {
            const here: TileXY = [Math.floor(sim.player.x), Math.floor(sim.player.y)];
            this.via = botPath(sim.grid, here, step.to) ?? [];
            this.via.pop(); // the last tile is the target itself
          }
          const next = this.via?.[0];
          const tx = next ? next.x : step.to[0] + 0.5;
          const ty = next ? next.y : step.to[1] + 0.5;
          const dx = tx - sim.player.x;
          const dy = ty - sim.player.y;
          const d = Math.hypot(dx, dy);
          if (next && d < ARRIVE_VIA) {
            this.via?.shift();
            this.bestDist = Infinity;
            this.sinceProgress = 0;
            continue;
          }
          if (!next && d < ARRIVE) {
            this.advance();
            continue;
          }
          if (d < this.bestDist - 0.01) {
            this.bestDist = d;
            this.sinceProgress = 0;
          } else if (++this.sinceProgress > STUCK_TICKS) {
            this.stuck = true;
            return NO_INPUT;
          }
          // Slow down on arrival so we don't overshoot the waypoint.
          const mag = PACE_MAGNITUDE[step.pace ?? 'walk'];
          return { moveX: (dx / d) * mag, moveY: (dy / d) * mag };
        }
      }
    }
    return NO_INPUT;
  }

  private advance(): void {
    this.index++;
    this.via = null;
    this.waitLeft = -1;
    this.bestDist = Infinity;
    this.sinceProgress = 0;
  }
}

export interface BotRunResult {
  readonly outcome: 'escaped' | 'caught' | 'stuck' | 'timeout' | 'route-ended';
  readonly ticks: number;
  readonly pings: number;
  readonly stepIndex: number;
  readonly events: readonly SimEvent[];
}

/** Runs a level's bot route to the end. Being caught counts as a failure. */
export function runBotRoute(
  level: ParsedLevel,
  seed: Seed,
  route: readonly BotStep[] = level.data.botRoute,
  maxTicks = 10 * 60 * TICK_RATE,
): BotRunResult {
  const sim = new Simulation(level, seed);
  const bot = new BotDriver(route);
  const events: SimEvent[] = [];
  const result = (outcome: BotRunResult['outcome']): BotRunResult => ({
    outcome,
    ticks: sim.tick,
    pings: sim.pingsUsed,
    stepIndex: bot.stepIndex,
    events,
  });
  while (sim.tick < maxTicks) {
    const input = bot.nextInput(sim);
    if (bot.stuck) return result('stuck');
    events.push(...sim.step(input));
    if (sim.status === 'escaped') return result('escaped');
    if (sim.status === 'caught') return result('caught');
    if (bot.finished) return result('route-ended');
  }
  return result('timeout');
}
