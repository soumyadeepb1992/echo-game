import { resolveCircle } from './collision';
import {
  createCreature,
  hearNoise,
  updateCreature,
  type CreatureEvent,
  type CreatureState,
  type TrailPoint,
} from './creatures';
import { TICK_MS, TICK_RATE } from './fixedTimestep';
import { Tile, type TileGrid } from './grid';
import type { CreatureKind, ItemKind, ParsedLevel, TileXY } from './level';
import { canHear, type Noise } from './noise';
import { lineOfSight, traverseTiles } from './raycast';
import { computeReveal, tileVisible, type RevealPiece } from './reveal';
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
  /** Throw an echo stone towards this world point (clamped to the maximum range). */
  readonly throw?: { readonly x: number; readonly y: number };
}

export const NO_INPUT: TickInput = { moveX: 0, moveY: 0 };

export interface PlayerState {
  x: number;
  y: number;
  pace: Pace;
  stepAccum: number;
  /** Standing still in a hiding alcove: creatures can't catch you (spec 5). */
  hidden: boolean;
}

export interface PulseState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly revealRadius: number;
  readonly startTick: number;
  readonly revealedCreatures: Set<number>;
}

export interface StoneFlight {
  readonly id: number;
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly startTick: number;
  readonly landTick: number;
}

/** Something on the floor that a pulse lit up (for the renderer). */
export interface LitFeature {
  readonly kind: 'water' | 'alcove' | 'lever' | 'lock' | ItemKind;
  readonly tx: number;
  readonly ty: number;
  readonly dist: number;
}

/** What the player carries and what has changed in the level: restored on a restart. */
interface Progress {
  stones: number;
  keys: number;
  readonly taken: Set<number>;
  readonly levers: Set<number>;
  readonly unlocked: Set<number>;
}

const copyProgress = (p: Progress): Progress => ({
  stones: p.stones,
  keys: p.keys,
  taken: new Set(p.taken),
  levers: new Set(p.levers),
  unlocked: new Set(p.unlocked),
});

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
      readonly features: readonly LitFeature[];
    }
  | { readonly type: 'ping-denied' }
  | {
      readonly type: 'footstep';
      readonly who: 'player' | 'creature';
      readonly kind?: CreatureKind;
      readonly x: number;
      readonly y: number;
      readonly radius: number;
      readonly alerted: boolean;
      readonly water: boolean;
    }
  | {
      readonly type: 'creature-revealed';
      readonly creatureId: number;
      readonly kind: CreatureKind;
      readonly pulseId: number;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'creature-alerted';
      readonly creatureId: number;
      readonly kind: CreatureKind;
      /** A Sleeper woke up. */
      readonly woke: boolean;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'creature-breath';
      readonly creatureId: number;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'fake-ping';
      readonly creatureId: number;
      readonly x: number;
      readonly y: number;
      readonly pieces: readonly RevealPiece[];
    }
  | {
      readonly type: 'mimic-call';
      readonly creatureId: number;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'stone-thrown';
      readonly flight: StoneFlight;
    }
  | {
      readonly type: 'stone-landed';
      readonly id: number;
      readonly x: number;
      readonly y: number;
      readonly noiseRadius: number;
      readonly pieces: readonly RevealPiece[];
    }
  | {
      readonly type: 'pickup';
      readonly kind: ItemKind;
      readonly itemId: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: 'lever'; readonly index: number; readonly x: number; readonly y: number }
  | { readonly type: 'unlocked'; readonly x: number; readonly y: number }
  | {
      readonly type: 'doors-changed';
      readonly opened: readonly TileXY[];
      readonly closed: readonly TileXY[];
    }
  | { readonly type: 'checkpoint'; readonly index: number; readonly x: number; readonly y: number }
  | {
      readonly type: 'caught';
      readonly cause: 'creature' | 'flood';
      readonly creatureId: number;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: 'escaped' };

const DT = TICK_MS / 1000;
const PLAYER_NOISES = new Set<Noise['source']>(['step', 'splash', 'ping', 'lever', 'unlock']);

/**
 * The deterministic game simulation (pure TypeScript, no Phaser): one `step` per fixed tick.
 * Same level + same seed + same inputs = same result.
 */
export class Simulation {
  /** This run's own grid: doors open in it, never in the shared level. */
  readonly grid: TileGrid;
  walls: WallSegment[];
  tick = 0;
  status: SimStatus = 'playing';
  pingsUsed = 0;
  caughtCount = 0;
  player: PlayerState;
  creatures: CreatureState[] = [];
  pulses: PulseState[] = [];
  stones: StoneFlight[] = [];
  trail: TrailPoint[] = [];
  /** Index of the last checkpoint reached, or -1 for the level start. */
  checkpoint = -1;
  private progress: Progress;
  private saved: Progress;
  private lastPingTick = -Infinity;
  private lastThrowTick = -Infinity;
  private nextPulseId = 1;
  private nextStoneId = 1;
  private nextTrailSeq = 0;
  private floodStartTick = 0;
  private floodFromRow = Infinity;

  constructor(
    readonly level: ParsedLevel,
    readonly seed: Seed,
  ) {
    this.grid = level.grid.clone();
    this.walls = buildWallSegments(this.grid);
    this.progress = {
      stones: Math.min(TUNING.stone.maxCarried, level.data.startStones ?? 0),
      keys: 0,
      taken: new Set(),
      levers: new Set(),
      unlocked: new Set(),
    };
    this.saved = copyProgress(this.progress);
    this.player = this.freshPlayer();
    this.resetFlood();
    this.spawnCreatures();
  }

  /** Ticks until the next pulse is allowed (0 = ready). */
  get pingCooldown(): number {
    return Math.max(0, TUNING.pulse.cooldownTicks - (this.tick - this.lastPingTick));
  }

  get elapsedMs(): number {
    return this.tick * TICK_MS;
  }

  /** Echo stones thrown so far this run. */
  get stonesThrown(): number {
    return this.nextStoneId - 1;
  }

  get stonesCarried(): number {
    return this.progress.stones;
  }

  get keysCarried(): number {
    return this.progress.keys;
  }

  /** Is this item still lying in the level? */
  isItemPresent(id: number): boolean {
    return !this.progress.taken.has(id);
  }

  get firefliesCollected(): number {
    let n = 0;
    for (const item of this.level.items)
      if (item.kind === 'firefly' && this.progress.taken.has(item.id)) n++;
    return n;
  }

  isLeverPulled(index: number): boolean {
    return this.progress.levers.has(index);
  }

  /** The flood's surface (a world y; water fills everything below it), or null without a flood. */
  get floodLevel(): number | null {
    const f = this.level.data.flood;
    if (!f) return null;
    const seconds = Math.max(0, (this.tick - this.floodStartTick) / TICK_RATE - f.delaySeconds);
    return this.floodFromRow + 1 - seconds * f.rowsPerSecond;
  }

  step(input: TickInput): SimEvent[] {
    if (this.status !== 'playing') return [];
    const events: SimEvent[] = [];
    const noises: Noise[] = [];

    this.movePlayer(input, events, noises);
    this.touchObjects(events, noises);
    if (input.ping) this.firePing(input.ping.charge, events, noises);
    if (input.throw) this.throwStone(input.throw.x, input.throw.y, events);
    this.landStones(events, noises);
    this.recordTrail(noises);

    for (const c of this.creatures) {
      for (const n of noises) {
        if (canHear(this.grid, n, c.x, c.y)) {
          const wasAsleep = c.mode === 'asleep';
          if (hearNoise(this.grid, c, n)) {
            events.push({
              type: 'creature-alerted',
              creatureId: c.id,
              kind: c.kind,
              woke: wasAsleep,
              x: n.x,
              y: n.y,
            });
          }
        }
      }
      updateCreature(this.grid, c, DT, {
        trail: this.trail,
        emit: (e) => this.onCreatureEvent(c, e, events),
      });
    }

    this.updatePulses(events);
    this.tick++;

    const p = this.player;
    const reach = TUNING.player.radius + TUNING.creatures.radius;
    const catcher = p.hidden
      ? undefined
      : this.creatures.find((c) => Math.hypot(c.x - p.x, c.y - p.y) < reach);
    const flood = this.floodLevel;
    if (catcher) {
      this.caught(events, 'creature', catcher.id, catcher.x, catcher.y);
    } else if (flood !== null && p.y > flood) {
      this.caught(events, 'flood', -1, p.x, p.y);
    } else if (Math.hypot(this.level.exit.x - p.x, this.level.exit.y - p.y) < TUNING.exitRadius) {
      this.status = 'escaped';
      events.push({ type: 'escaped' });
    }
    return events;
  }

  private caught(
    events: SimEvent[],
    cause: 'creature' | 'flood',
    id: number,
    x: number,
    y: number,
  ): void {
    this.status = 'caught';
    this.caughtCount++;
    events.push({ type: 'caught', cause, creatureId: id, x, y });
  }

  /**
   * After being caught: back to the last checkpoint (spec 3.5). Creatures reset; what you carried
   * and changed since the checkpoint is undone. Returns events for doors that closed again.
   */
  restartFromCheckpoint(): SimEvent[] {
    this.progress = copyProgress(this.saved);
    const events = this.applyDoors();
    this.player = this.freshPlayer();
    this.pulses = [];
    this.stones = [];
    this.trail = [];
    this.lastPingTick = -Infinity;
    this.lastThrowTick = -Infinity;
    this.resetFlood();
    this.spawnCreatures();
    this.status = 'playing';
    return events;
  }

  private freshPlayer(): PlayerState {
    const cp = this.level.checkpoints[this.checkpoint];
    const at = cp ? { x: cp[0] + 0.5, y: cp[1] + 0.5 } : this.level.start;
    return { x: at.x, y: at.y, pace: 'still', stepAccum: 0, hidden: false };
  }

  private resetFlood(): void {
    const f = this.level.data.flood;
    if (!f) return;
    this.floodStartTick = this.tick;
    const cp = this.level.checkpoints[this.checkpoint];
    this.floodFromRow = cp ? Math.min(f.fromRow, cp[1] + TUNING.floodRestartGap) : f.fromRow;
  }

  private spawnCreatures(): void {
    // Re-seeded per attempt, so each retry is reproducible too.
    const rng = new Rng(`${this.seed}:${this.level.data.id}:${this.caughtCount}`);
    this.creatures = this.level.data.creatures.map((spec, i) =>
      createCreature(i, spec, rng.fork(`creature-${i}`)),
    );
  }

  private onCreatureEvent(c: CreatureState, e: CreatureEvent, events: SimEvent[]): void {
    switch (e.type) {
      case 'step':
        events.push({
          type: 'footstep',
          who: 'creature',
          kind: c.kind,
          x: e.x,
          y: e.y,
          radius: 1,
          alerted: e.alerted,
          water: this.grid.tileAtPoint(e.x, e.y) === Tile.Water,
        });
        break;
      case 'breath':
        events.push({ type: 'creature-breath', creatureId: c.id, x: e.x, y: e.y });
        break;
      case 'call':
        events.push({ type: 'mimic-call', creatureId: c.id, x: e.x, y: e.y });
        break;
      case 'fake-ping': {
        // Real walls, shown in the wrong place: a lie that looks like a ping (spec 4).
        const M = TUNING.creatures.mimic;
        const angle = c.rng.next() * Math.PI * 2;
        const shift = M.fakeShift * (0.6 + 0.4 * c.rng.next());
        const dx = Math.round(Math.cos(angle) * shift * 2) / 2;
        const dy = Math.round(Math.sin(angle) * shift * 2) / 2;
        const pieces = computeReveal(this.grid, this.walls, e.x, e.y, M.fakeReveal).map((p) => ({
          ...p,
          ax: p.ax + dx,
          ay: p.ay + dy,
          bx: p.bx + dx,
          by: p.by + dy,
        }));
        events.push({ type: 'fake-ping', creatureId: c.id, x: e.x + dx, y: e.y + dy, pieces });
        break;
      }
    }
  }

  private movePlayer(input: TickInput, events: SimEvent[], noises: Noise[]): void {
    const P = TUNING.player;
    const p = this.player;
    const mag = Math.min(1, Math.hypot(input.moveX, input.moveY));
    const inAlcove = this.grid.tileAtPoint(p.x, p.y) === Tile.Alcove;
    if (!(mag >= P.deadZone)) {
      p.pace = 'still';
      p.hidden = inAlcove;
      return;
    }
    p.hidden = false;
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
      const tile = this.grid.tileAtPoint(p.x, p.y);
      if (tile === Tile.Alcove) return; // footsteps are silent in an alcove
      const water = tile === Tile.Water;
      const radius =
        (water
          ? Math.max(TUNING.noise.splash, TUNING.noise.step[p.pace])
          : TUNING.noise.step[p.pace]) * this.echo;
      noises.push({ x: p.x, y: p.y, radius, source: water ? 'splash' : 'step' });
      events.push({
        type: 'footstep',
        who: 'player',
        x: p.x,
        y: p.y,
        radius,
        alerted: false,
        water,
      });
    }
  }

  /** Pick-ups, levers, locked doors and checkpoints within reach (spec 5). */
  private touchObjects(events: SimEvent[], noises: Noise[]): void {
    const p = this.player;
    const near = (tx: number, ty: number, r = TUNING.touch): boolean =>
      Math.hypot(tx + 0.5 - p.x, ty + 0.5 - p.y) < r;
    const prog = this.progress;

    for (const item of this.level.items) {
      if (prog.taken.has(item.id) || !near(item.tx, item.ty)) continue;
      if (item.kind === 'stone') {
        if (prog.stones >= TUNING.stone.maxCarried) continue;
        prog.stones++;
      } else if (item.kind === 'key') {
        prog.keys++;
      }
      prog.taken.add(item.id);
      events.push({
        type: 'pickup',
        kind: item.kind,
        itemId: item.id,
        x: item.tx + 0.5,
        y: item.ty + 0.5,
      });
    }

    this.level.levers.forEach((lever, i) => {
      if (prog.levers.has(i) || !near(lever.at[0], lever.at[1])) return;
      prog.levers.add(i);
      const x = lever.at[0] + 0.5;
      const y = lever.at[1] + 0.5;
      events.push({ type: 'lever', index: i, x, y });
      noises.push({ x, y, radius: TUNING.noise.lever * this.echo, source: 'lever' });
      events.push(...this.applyDoors());
    });

    if (prog.keys > 0) {
      this.level.lockedDoors.forEach(([tx, ty], i) => {
        if (prog.unlocked.has(i) || prog.keys === 0) return;
        // Touching the door's face: nearest point of the tile within reach.
        const cx = clamp(p.x, tx, tx + 1);
        const cy = clamp(p.y, ty, ty + 1);
        if (Math.hypot(cx - p.x, cy - p.y) > TUNING.player.radius + 0.12) return;
        prog.keys--;
        prog.unlocked.add(i);
        events.push({ type: 'unlocked', x: tx + 0.5, y: ty + 0.5 });
        noises.push({ x: p.x, y: p.y, radius: TUNING.noise.unlock * this.echo, source: 'unlock' });
        events.push(...this.applyDoors());
      });
    }

    this.level.checkpoints.forEach(([tx, ty], i) => {
      if (i === this.checkpoint || !near(tx, ty)) return;
      // Only forward: an earlier beacon doesn't take over from a later one.
      if (i < this.checkpoint) return;
      this.checkpoint = i;
      this.saved = copyProgress(prog);
      events.push({ type: 'checkpoint', index: i, x: tx + 0.5, y: ty + 0.5 });
    });
  }

  /** Makes the grid's doors match the levers pulled and locks opened. */
  private applyDoors(): SimEvent[] {
    const opened: TileXY[] = [];
    const closed: TileXY[] = [];
    const set = (t: TileXY, open: boolean): void => {
      if (this.grid.isSolid(t[0], t[1]) !== open) return;
      this.grid.setSolid(t[0], t[1], !open);
      (open ? opened : closed).push(t);
    };
    const leverOpen = new Set<string>();
    this.level.levers.forEach((l, i) => {
      if (this.progress.levers.has(i)) for (const d of l.doors) leverOpen.add(`${d[0]},${d[1]}`);
    });
    for (const d of this.level.doors) set(d, leverOpen.has(`${d[0]},${d[1]}`));
    this.level.lockedDoors.forEach((d, i) => set(d, this.progress.unlocked.has(i)));
    if (opened.length === 0 && closed.length === 0) return [];
    this.walls = buildWallSegments(this.grid);
    return [{ type: 'doors-changed', opened, closed }];
  }

  /** How far sound carries in this level (spec 6, "Echo Chamber"): scales noises and pings. */
  private get echo(): number {
    return this.level.data.echo ?? 1;
  }

  /** Pings left under the level's `pingLimit`, or null when there is no limit. */
  get pingsLeft(): number | null {
    const limit = this.level.data.pingLimit;
    return limit === undefined ? null : Math.max(0, limit - this.pingsUsed);
  }

  private firePing(rawCharge: number, events: SimEvent[], noises: Noise[]): void {
    if (this.pingCooldown > 0 || this.pingsLeft === 0) {
      events.push({ type: 'ping-denied' });
      return;
    }
    const charge = clamp(rawCharge, 0, 1);
    const revealRadius = lerp(TUNING.pulse.revealSmall, TUNING.pulse.revealBig, charge) * this.echo;
    const noiseRadius = lerp(TUNING.noise.pingSmall, TUNING.noise.pingBig, charge) * this.echo;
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
      features: this.litFeatures(x, y, revealRadius),
    });
  }

  /** Water, alcoves and objects a pulse from (x, y) lights up. */
  private litFeatures(x: number, y: number, radius: number): LitFeature[] {
    const out: LitFeature[] = [];
    const add = (kind: LitFeature['kind'], tx: number, ty: number): void => {
      const d = tileVisible(this.grid, x, y, tx, ty, radius);
      if (d !== null) out.push({ kind, tx, ty, dist: d });
    };
    const r = Math.ceil(radius);
    for (let ty = Math.floor(y) - r; ty <= Math.floor(y) + r; ty++) {
      for (let tx = Math.floor(x) - r; tx <= Math.floor(x) + r; tx++) {
        const t = this.grid.tileAt(tx, ty);
        if (t === Tile.Water) add('water', tx, ty);
        else if (t === Tile.Alcove) add('alcove', tx, ty);
      }
    }
    for (const item of this.level.items)
      if (!this.progress.taken.has(item.id)) add(item.kind, item.tx, item.ty);
    this.level.levers.forEach((l, i) => {
      if (!this.progress.levers.has(i)) add('lever', l.at[0], l.at[1]);
    });
    this.level.lockedDoors.forEach(([tx, ty], i) => {
      if (this.progress.unlocked.has(i)) return;
      // The door itself is solid: light it if a tile beside it is visible.
      const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
      if (d <= radius + 0.5 && this.faceVisible(x, y, tx, ty))
        out.push({ kind: 'lock', tx, ty, dist: d });
    });
    return out.sort((a, b) => a.dist - b.dist);
  }

  private faceVisible(x: number, y: number, tx: number, ty: number): boolean {
    for (const [dx, dy] of [
      [0.5, -0.02],
      [0.5, 1.02],
      [-0.02, 0.5],
      [1.02, 0.5],
    ] as const) {
      if (lineOfSight(this.grid, x, y, tx + dx, ty + dy)) return true;
    }
    return false;
  }

  private throwStone(tx: number, ty: number, events: SimEvent[]): void {
    const S = TUNING.stone;
    if (this.progress.stones <= 0 || this.tick - this.lastThrowTick < S.cooldownTicks) return;
    const p = this.player;
    let dx = tx - p.x;
    let dy = ty - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const dist = Math.min(len, S.maxRange);
    dx /= len;
    dy /= len;
    // Fly straight until the target or the first wall, landing just in front of it.
    let land = dist;
    traverseTiles(p.x, p.y, p.x + dx * dist, p.y + dy * dist, (cx, cy) => {
      if (!this.grid.isSolid(cx, cy)) return true;
      const tMinX = dx > 0 ? (cx - p.x) / dx : dx < 0 ? (cx + 1 - p.x) / dx : -Infinity;
      const tMinY = dy > 0 ? (cy - p.y) / dy : dy < 0 ? (cy + 1 - p.y) / dy : -Infinity;
      land = Math.max(0, Math.max(tMinX, tMinY) - 0.2);
      return false;
    });
    this.progress.stones--;
    this.lastThrowTick = this.tick;
    const flight: StoneFlight = {
      id: this.nextStoneId++,
      fromX: p.x,
      fromY: p.y,
      toX: p.x + dx * land,
      toY: p.y + dy * land,
      startTick: this.tick,
      landTick: this.tick + Math.max(1, Math.round((land / S.speed) * TICK_RATE)),
    };
    this.stones.push(flight);
    events.push({ type: 'stone-thrown', flight });
  }

  private landStones(events: SimEvent[], noises: Noise[]): void {
    this.stones = this.stones.filter((s) => {
      if (this.tick < s.landTick) return true;
      const radius = TUNING.noise.stone * this.echo;
      noises.push({ x: s.toX, y: s.toY, radius, source: 'stone' });
      events.push({
        type: 'stone-landed',
        id: s.id,
        x: s.toX,
        y: s.toY,
        noiseRadius: radius,
        pieces: computeReveal(this.grid, this.walls, s.toX, s.toY, TUNING.stone.reveal),
      });
      return false;
    });
  }

  /** The Stalker's trail: the player's own noises, oldest first (spec 4). */
  private recordTrail(noises: Noise[]): void {
    for (let i = 0; i < noises.length; i++) {
      const n = noises[i] as Noise;
      if (!PLAYER_NOISES.has(n.source)) continue;
      // Sneaking leaves no trail: that's how you lose a Stalker (spec 4).
      if (n.source === 'step' && n.radius <= TUNING.noise.step.sneak) continue;
      const seq = this.nextTrailSeq++;
      noises[i] = { ...n, seq };
      this.trail.push({ x: n.x, y: n.y, seq, tick: this.tick });
    }
    const oldest = this.tick - TUNING.trailTicks;
    while (this.trail.length > 0 && (this.trail[0] as TrailPoint).tick < oldest) this.trail.shift();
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
        if (c.kind === 'mimic') c.exposed = true; // a real pulse shows it for what it is
        events.push({
          type: 'creature-revealed',
          creatureId: c.id,
          kind: c.kind,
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
    stones: sim.stonesCarried,
    player: [r(sim.player.x), r(sim.player.y), sim.player.pace, sim.player.hidden],
    creatures: sim.creatures.map((c) => [r(c.x), r(c.y), c.mode, c.patrolIndex, c.searchTicks]),
  });
}
