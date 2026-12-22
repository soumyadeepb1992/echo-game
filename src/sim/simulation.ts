import { resolveCircle } from './collision';
import { TICK_MS, TICK_RATE } from './fixedTimestep';
import type { ParsedLevel } from './level';
import { createListener, hearNoise, updateListener, type CreatureState } from './listener';
import { canHear, type Noise } from './noise';
import { lineOfSight } from './raycast';
import { computeReveal, type RevealPiece } from './reveal';
import { Rng, type Seed } from './rng';
import { TUNING } from './tuning';
import { clamp, lerp } from './vec';
import { buildWallSegments, type WallSegment } from './walls';

export type Pace = 'still' | 'sneak' | 'walk' | 'run';
export type SimStatus = 'playing' | 'caught' | 'escaped';

/** Player intent for one tick. Move is the joystick vector (length 0..1). */
export interface TickInput {
  readonly moveX: number;
  readonly moveY: number;
  /** Fire a pulse this tick. charge 0 = small ping (tap), 1 = full big ping (held ~1 s). */
  readonly ping?: { readonly charge: number };
}

export const NO_INPUT: TickInput = { moveX: 0, moveY: 0 };

export interface PlayerState {
  x: number;
  y: number;
  pace: Pace;
  stepAccum: number;
}

export interface PulseState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly revealRadius: number;
  readonly startTick: number;
  readonly revealedCreatures: Set<number>;
}

/** Everything the renderer, audio and haptics need to react to. */
export type SimEvent =
  | {
      readonly type: 'ping';
      readonly pulseId: number;
      readonly x: number;
      readonly y: number;
      readonly charge: number;
      readonly revealRadius: number;
      readonly noiseRadius: number;
      readonly pieces: readonly RevealPiece[];
    }
  | { readonly type: 'ping-denied' }
  | {
      readonly type: 'footstep';
      readonly who: 'player' | 'creature';
      readonly x: number;
      readonly y: number;
      readonly radius: number;
      readonly alerted: boolean;
    }
  | {
      readonly type: 'creature-revealed';
      readonly creatureId: number;
      readonly pulseId: number;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'creature-alerted';
      readonly creatureId: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: 'caught'; readonly creatureId: number; readonly x: number; readonly y: number }
  | { readonly type: 'escaped' };

const DT = TICK_MS / 1000;

/**
 * The deterministic game simulation (pure TypeScript, no Phaser): one `step` per fixed tick.
 * Same level + same seed + same inputs = same result.
 */
export class Simulation {
  readonly walls: readonly WallSegment[];
  tick = 0;
  status: SimStatus = 'playing';
  pingsUsed = 0;
  caughtCount = 0;
  player: PlayerState;
  creatures: CreatureState[] = [];
  pulses: PulseState[] = [];
  private lastPingTick = -Infinity;
  private nextPulseId = 1;

  constructor(
    readonly level: ParsedLevel,
    readonly seed: Seed,
  ) {
    this.walls = buildWallSegments(level.grid);
    this.player = this.freshPlayer();
    this.spawnCreatures();
  }

  get grid() {
    return this.level.grid;
  }

  /** Ticks until the next pulse is allowed (0 = ready). */
  get pingCooldown(): number {
    return Math.max(0, TUNING.pulse.cooldownTicks - (this.tick - this.lastPingTick));
  }

  get elapsedMs(): number {
    return this.tick * TICK_MS;
  }

  step(input: TickInput): SimEvent[] {
    if (this.status !== 'playing') return [];
    const events: SimEvent[] = [];
    const noises: Noise[] = [];

    this.movePlayer(input, events, noises);
    if (input.ping) this.firePing(input.ping.charge, events, noises);

    for (const c of this.creatures) {
      for (const n of noises) {
        if (canHear(this.grid, n, c.x, c.y) && hearNoise(this.grid, c, n.x, n.y)) {
          events.push({ type: 'creature-alerted', creatureId: c.id, x: n.x, y: n.y });
        }
      }
      updateListener(this.grid, c, DT, (s) =>
        events.push({
          type: 'footstep',
          who: 'creature',
          x: s.x,
          y: s.y,
          radius: 1,
          alerted: s.alerted,
        }),
      );
    }

    this.updatePulses(events);
    this.tick++;

    const p = this.player;
    const reach = TUNING.player.radius + TUNING.listener.radius;
    const catcher = this.creatures.find((c) => Math.hypot(c.x - p.x, c.y - p.y) < reach);
    if (catcher) {
      this.status = 'caught';
      this.caughtCount++;
      events.push({ type: 'caught', creatureId: catcher.id, x: catcher.x, y: catcher.y });
    } else if (Math.hypot(this.level.exit.x - p.x, this.level.exit.y - p.y) < TUNING.exitRadius) {
      this.status = 'escaped';
      events.push({ type: 'escaped' });
    }
    return events;
  }

  /** After being caught: back to the last checkpoint with creatures reset (spec 3.5). */
  restartFromCheckpoint(): void {
    this.player = this.freshPlayer();
    this.pulses = [];
    this.lastPingTick = -Infinity;
    this.spawnCreatures();
    this.status = 'playing';
  }

  private freshPlayer(): PlayerState {
    return { x: this.level.start.x, y: this.level.start.y, pace: 'still', stepAccum: 0 };
  }

  private spawnCreatures(): void {
    // Re-seeded per attempt, so each retry is reproducible too.
    const rng = new Rng(`${this.seed}:${this.level.data.id}:${this.caughtCount}`);
    this.creatures = this.level.data.creatures.map((spec, i) =>
      createListener(i, spec, rng.fork(`creature-${i}`)),
    );
  }

  private movePlayer(input: TickInput, events: SimEvent[], noises: Noise[]): void {
    const P = TUNING.player;
    const p = this.player;
    const mag = Math.min(1, Math.hypot(input.moveX, input.moveY));
    if (!(mag >= P.deadZone)) {
      p.pace = 'still';
      return;
    }
    p.pace = mag < P.sneakMax ? 'sneak' : mag > P.runMin ? 'run' : 'walk';
    const speed = P.speed[p.pace];
    const beforeX = p.x;
    const beforeY = p.y;
    p.x += (input.moveX / mag) * speed * DT;
    p.y += (input.moveY / mag) * speed * DT;
    resolveCircle(this.grid, p, P.radius);

    p.stepAccum += Math.hypot(p.x - beforeX, p.y - beforeY);
    if (p.stepAccum >= P.stride) {
      p.stepAccum -= P.stride;
      const radius = TUNING.noise.step[p.pace];
      noises.push({ x: p.x, y: p.y, radius, source: 'step' });
      events.push({ type: 'footstep', who: 'player', x: p.x, y: p.y, radius, alerted: false });
    }
  }

  private firePing(rawCharge: number, events: SimEvent[], noises: Noise[]): void {
    if (this.pingCooldown > 0) {
      events.push({ type: 'ping-denied' });
      return;
    }
    const charge = clamp(rawCharge, 0, 1);
    const revealRadius = lerp(TUNING.pulse.revealSmall, TUNING.pulse.revealBig, charge);
    const noiseRadius = lerp(TUNING.noise.pingSmall, TUNING.noise.pingBig, charge);
    const { x, y } = this.player;
    const pulse: PulseState = {
      id: this.nextPulseId++,
      x,
      y,
      revealRadius,
      startTick: this.tick,
      revealedCreatures: new Set(),
    };
    this.pulses.push(pulse);
    this.lastPingTick = this.tick;
    this.pingsUsed++;
    noises.push({ x, y, radius: noiseRadius, source: 'ping' });
    events.push({
      type: 'ping',
      pulseId: pulse.id,
      x,
      y,
      charge,
      revealRadius,
      noiseRadius,
      pieces: computeReveal(this.grid, this.walls, x, y, revealRadius),
    });
  }

  /** Expanding rings reveal creatures they pass over, if in line of sight (spec 3.2). */
  private updatePulses(events: SimEvent[]): void {
    const ringSpeed = TUNING.pulse.ringSpeed;
    this.pulses = this.pulses.filter((pulse) => {
      const ring = ((this.tick + 1 - pulse.startTick) / TICK_RATE) * ringSpeed;
      const reach = Math.min(ring, pulse.revealRadius);
      for (const c of this.creatures) {
        if (pulse.revealedCreatures.has(c.id)) continue;
        if (Math.hypot(c.x - pulse.x, c.y - pulse.y) > reach) continue;
        if (!lineOfSight(this.grid, pulse.x, pulse.y, c.x, c.y)) continue;
        pulse.revealedCreatures.add(c.id);
        events.push({
          type: 'creature-revealed',
          creatureId: c.id,
          pulseId: pulse.id,
          x: c.x,
          y: c.y,
        });
      }
      return ring < pulse.revealRadius;
    });
  }
}

/** Compact, comparable snapshot of the state (for determinism tests and replays). */
export function snapshot(sim: Simulation): string {
  const r = (v: number): number => Math.round(v * 1e6) / 1e6;
  return JSON.stringify({
    tick: sim.tick,
    status: sim.status,
    pings: sim.pingsUsed,
    player: [r(sim.player.x), r(sim.player.y), sim.player.pace],
    creatures: sim.creatures.map((c) => [r(c.x), r(c.y), c.mode, c.patrolIndex, c.searchTicks]),
  });
}
