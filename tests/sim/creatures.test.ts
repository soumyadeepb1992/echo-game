import { describe, expect, it } from 'vitest';
import { parseLevel, type CreatureSpec } from '../../src/sim/level';
import { NO_INPUT, Simulation, type SimEvent, type TickInput } from '../../src/sim/simulation';
import { TUNING } from '../../src/sim/tuning';

const HALL = [
  '######################',
  '#....................#',
  '#....................#',
  '#P..................E#',
  '######################',
];

const lvl = (creatures: CreatureSpec[], tiles = HALL, startStones = 0) =>
  parseLevel({
    id: 'creatures',
    name: 'Creatures',
    twist: 'A level made for a unit test.',
    par: 3,
    tiles,
    creatures,
    startStones,
    botRoute: [{ do: 'ping' }],
  });

function run(sim: Simulation, ticks: number, input: TickInput = NO_INPUT): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...sim.step(input));
  return events;
}

const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('Sleeper', () => {
  it('sleeps in place and breathes, so you can hear where it is', () => {
    const sim = new Simulation(lvl([{ kind: 'sleeper', patrol: [[10, 1]] }]), 1);
    const events = run(sim, 60 * 8);
    expect(sim.creatures[0]).toMatchObject({ x: 10.5, y: 1.5, mode: 'asleep' });
    expect(of(events, 'creature-breath').length).toBeGreaterThanOrEqual(2);
  });

  it('does not wake for sneaking past, but wakes for walking', () => {
    const quiet = new Simulation(lvl([{ kind: 'sleeper', patrol: [[10, 2]] }]), 1);
    run(quiet, 60 * 6, { moveX: 0.35, moveY: 0 });
    expect(quiet.creatures[0]?.mode).toBe('asleep');
    const loud = new Simulation(lvl([{ kind: 'sleeper', patrol: [[10, 2]] }]), 1);
    const events = run(loud, 60 * 4, { moveX: 0.65, moveY: 0 });
    expect(of(events, 'creature-alerted')[0]).toMatchObject({ kind: 'sleeper', woke: true });
  });

  it('rushes faster than you can run, searches, then sleeps where it stands', () => {
    const sim = new Simulation(lvl([{ kind: 'sleeper', patrol: [[12, 2]] }], HALL, 1), 1);
    expect(TUNING.creatures.sleeper.chaseSpeed).toBeGreaterThan(TUNING.player.speed.run);
    run(sim, 1, { ...NO_INPUT, throw: { x: 8.5, y: 2.5 } });
    run(sim, 60 * 2);
    expect(sim.creatures[0]?.mode).toBe('searching');
    run(sim, 60 * 6);
    const c = sim.creatures[0]!;
    expect(c.mode).toBe('asleep');
    expect(Math.hypot(c.x - 12.5, c.y - 2.5)).toBeGreaterThan(1.5);
  });
});

describe('Stalker', () => {
  it('follows your footstep trail once it hears you', () => {
    const sim = new Simulation(lvl([{ kind: 'stalker', patrol: [[2, 1]] }]), 1);
    run(sim, 30, { moveX: 1, moveY: 0 }); // a few running steps nearby
    expect(sim.creatures[0]?.mode).toBe('tracking');
    // Walk on: it follows the same way you went.
    run(sim, 60 * 2, { moveX: 0.65, moveY: 0 });
    expect(sim.creatures[0]?.mode).toBe('tracking');
    expect(sim.creatures[0]!.x).toBeGreaterThan(3);
  });

  it('is slower than walking but faster than sneaking', () => {
    const s = TUNING.creatures.stalker.trackSpeed;
    expect(s).toBeLessThan(TUNING.player.speed.walk);
    expect(s).toBeGreaterThan(TUNING.player.speed.sneak);
  });

  it('ignores echo stones', () => {
    const sim = new Simulation(lvl([{ kind: 'stalker', patrol: [[10, 1]] }], HALL, 1), 1);
    const events = run(sim, 1, { ...NO_INPUT, throw: { x: 7.5, y: 1.5 } });
    events.push(...run(sim, 60));
    expect(of(events, 'creature-alerted')).toEqual([]);
    expect(sim.creatures[0]?.mode).toBe('idle');
  });

  it('loses the trail when you sneak for a while, then goes home', () => {
    const sim = new Simulation(lvl([{ kind: 'stalker', patrol: [[2, 1]] }]), 1);
    run(sim, 20, { moveX: 1, moveY: 0 });
    expect(sim.creatures[0]?.mode).toBe('tracking');
    // Sneak away: no new trail.
    run(sim, 60 * 3, { moveX: 0.35, moveY: 0 });
    run(sim, 60 * 8);
    expect(['returning', 'idle']).toContain(sim.creatures[0]?.mode);
    expect(sim.status).toBe('playing');
  });
});

describe('Mimic', () => {
  it('sends fake pings and calls like the exit, until a real pulse exposes it', () => {
    const sim = new Simulation(
      lvl([
        {
          kind: 'mimic',
          // Just out of earshot of a big ping (8), just inside its reveal (9).
          patrol: [[10, 3]],
        },
      ]),
      1,
    );
    const before = run(sim, 60 * 10);
    expect(of(before, 'fake-ping').length).toBeGreaterThanOrEqual(1);
    expect(of(before, 'mimic-call').length).toBeGreaterThanOrEqual(3);
    const fake = of(before, 'fake-ping')[0]!;
    expect(fake.pieces.length).toBeGreaterThan(0);

    const pinged = run(sim, 60, { ...NO_INPUT, ping: { charge: 1 } });
    expect(of(pinged, 'creature-revealed')[0]).toMatchObject({ kind: 'mimic' });
    expect(sim.creatures[0]?.exposed).toBe(true);
    const after = run(sim, 60 * 12);
    expect(of(after, 'fake-ping')).toEqual([]);
    expect(of(after, 'mimic-call')).toEqual([]);
  });
});
