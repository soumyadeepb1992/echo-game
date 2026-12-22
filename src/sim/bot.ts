import { TICK_RATE } from './fixedTimestep';
import type { BotPace, BotStep, ParsedLevel } from './level';
import { NO_INPUT, Simulation, type SimEvent, type TickInput } from './simulation';
import type { Seed } from './rng';

/** Joystick magnitude the bot uses for each pace (see TUNING.player thresholds). */
const PACE_MAGNITUDE: Record<BotPace, number> = { sneak: 0.35, walk: 0.65, run: 1 };
const ARRIVE = 0.12;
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
          const tx = step.to[0] + 0.5;
          const ty = step.to[1] + 0.5;
          const dx = tx - sim.player.x;
          const dy = ty - sim.player.y;
          const d = Math.hypot(dx, dy);
          if (d < ARRIVE) {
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
