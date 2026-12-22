import { describe, expect, it } from 'vitest';
import { hearNoise } from '../../src/sim/creatures';
import {
  NO_INPUT,
  Simulation,
  snapshot,
  type SimEvent,
  type TickInput,
} from '../../src/sim/simulation';
import { TUNING } from '../../src/sim/tuning';
import { level } from './helpers';

const HALL = [
  '#################',
  '#...............#',
  '#...............#',
  '#P............E.#',
  '#################',
];

function run(sim: Simulation, ticks: number, input: TickInput = NO_INPUT): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...sim.step(input));
  return events;
}

describe('Simulation: player', () => {
  it('reaches the exit and escapes', () => {
    const sim = new Simulation(level(HALL), 1);
    const events = run(sim, 60 * 8, { moveX: 0.7, moveY: 0 });
    expect(sim.status).toBe('escaped');
    expect(events.filter((e) => e.type === 'escaped')).toHaveLength(1);
    expect(events.some((e) => e.type === 'footstep' && e.who === 'player')).toBe(true);
  });

  it('moves faster and louder when running than sneaking', () => {
    const sneak = new Simulation(level(HALL), 1);
    const sprint = new Simulation(level(HALL), 1);
    const quiet = run(sneak, 60, { moveX: 0.3, moveY: 0 });
    const loud = run(sprint, 60, { moveX: 1, moveY: 0 });
    expect(sprint.player.x - 1.5).toBeCloseTo(TUNING.player.speed.run, 1);
    expect(sneak.player.x - 1.5).toBeCloseTo(TUNING.player.speed.sneak, 1);
    const radius = (evs: SimEvent[]) =>
      evs.flatMap((e) => (e.type === 'footstep' ? [e.radius] : []));
    expect(radius(quiet).every((r) => r === TUNING.noise.step.sneak)).toBe(true);
    expect(radius(loud).every((r) => r === TUNING.noise.step.run)).toBe(true);
  });

  it('enforces the ping cooldown', () => {
    const sim = new Simulation(level(HALL), 1);
    const ping = { ...NO_INPUT, ping: { charge: 0 } };
    const first = sim.step(ping);
    const second = sim.step(ping);
    expect(first.some((e) => e.type === 'ping')).toBe(true);
    expect(second.some((e) => e.type === 'ping-denied')).toBe(true);
    expect(sim.pingsUsed).toBe(1);
    run(sim, TUNING.pulse.cooldownTicks);
    expect(sim.step(ping).some((e) => e.type === 'ping')).toBe(true);
    expect(sim.pingsUsed).toBe(2);
  });

  it('a bigger charge reveals further', () => {
    const small = new Simulation(level(HALL), 1).step({ ...NO_INPUT, ping: { charge: 0 } });
    const big = new Simulation(level(HALL), 1).step({ ...NO_INPUT, ping: { charge: 1 } });
    const r = (evs: SimEvent[]) => evs.find((e) => e.type === 'ping');
    expect(r(small)).toMatchObject({
      revealRadius: TUNING.pulse.revealSmall,
      noiseRadius: TUNING.noise.pingSmall,
    });
    expect(r(big)).toMatchObject({
      revealRadius: TUNING.pulse.revealBig,
      noiseRadius: TUNING.noise.pingBig,
    });
  });
});

describe('Simulation: Listener', () => {
  it('ignores a small ping out of earshot but comes for a big one, and catches you', () => {
    const lvl = level(HALL, [{ kind: 'listener', patrol: [[8, 1]] }]);
    const sim = new Simulation(lvl, 1);
    sim.step({ ...NO_INPUT, ping: { charge: 0 } }); // noise 4 vs distance ≈ 7.3
    expect(sim.creatures[0]!.mode).toBe('patrol');
    run(sim, TUNING.pulse.cooldownTicks);
    const events = sim.step({ ...NO_INPUT, ping: { charge: 1 } }); // noise 8
    expect(events.some((e) => e.type === 'creature-alerted')).toBe(true);
    expect(sim.creatures[0]!.mode).toBe('alerted');
    const later = run(sim, 60 * 5);
    expect(sim.status).toBe('caught');
    expect(later.some((e) => e.type === 'caught')).toBe(true);
  });

  it('goes to the noise, searches, returns and resumes its patrol', () => {
    const lvl = level(HALL, [
      {
        kind: 'listener',
        patrol: [
          [10, 1],
          [12, 1],
        ],
      },
    ]);
    const sim = new Simulation(lvl, 1);
    const c = sim.creatures[0]!;
    expect(hearNoise(sim.grid, c, { x: 6.5, y: 2.5, radius: 4, source: 'stone' })).toBe(true);
    const modes = new Set<string>();
    for (let i = 0; i < 60 * 20; i++) {
      sim.step(NO_INPUT);
      modes.add(c.mode);
    }
    expect([...modes]).toEqual(['alerted', 'searching', 'returning', 'patrol']);
  });

  it('does not hear sneaking nearby, but hears running', () => {
    const lvl = level(HALL, [{ kind: 'listener', patrol: [[5, 3]] }]);
    const sneak = new Simulation(lvl, 1);
    run(sneak, 30, { moveX: 0.3, moveY: 0 });
    expect(sneak.creatures[0]!.mode).toBe('patrol');
    const sprint = new Simulation(lvl, 1);
    run(sprint, 30, { moveX: 1, moveY: 0 });
    expect(sprint.creatures[0]!.mode).toBe('alerted');
  });

  it('a pulse reveals a creature in line of sight, not one sealed behind walls', () => {
    const rows = [
      '###########',
      '#P........#',
      '#.....###.#',
      '#.....#.#.#',
      '#.....###E#',
      '###########',
    ];
    const lvl = level(rows, [
      { kind: 'listener', patrol: [[4, 1]] }, // in the open
      { kind: 'listener', patrol: [[7, 3]] }, // sealed in a pocket, within the ping radius
    ]);
    const sim = new Simulation(lvl, 1);
    const events = [...sim.step({ ...NO_INPUT, ping: { charge: 1 } }), ...run(sim, 60)];
    const revealed = events.flatMap((e) => (e.type === 'creature-revealed' ? [e.creatureId] : []));
    expect(revealed).toContain(0);
    expect(revealed).not.toContain(1);
  });

  it('restarts from the checkpoint after being caught', () => {
    const lvl = level(HALL, [{ kind: 'listener', patrol: [[3, 3]] }]);
    const sim = new Simulation(lvl, 1);
    run(sim, 60, { moveX: 1, moveY: 0 });
    expect(sim.status).toBe('caught');
    expect(sim.step({ moveX: 1, moveY: 0 })).toEqual([]); // frozen while caught
    sim.restartFromCheckpoint();
    expect(sim.status).toBe('playing');
    expect(sim.player).toMatchObject({ x: 1.5, y: 3.5 });
    expect(sim.creatures[0]).toMatchObject({ x: 3.5, y: 3.5, mode: 'patrol' });
    expect(sim.caughtCount).toBe(1);
  });
});

describe('Simulation: determinism', () => {
  it('produces identical states for the same seed and inputs', () => {
    const lvl = level(HALL, [
      {
        kind: 'listener',
        patrol: [
          [10, 1],
          [12, 2],
        ],
      },
    ]);
    const a = new Simulation(lvl, 'seed-a');
    const b = new Simulation(lvl, 'seed-a');
    hearNoise(a.grid, a.creatures[0]!, { x: 9.5, y: 3.5, radius: 5, source: 'stone' });
    hearNoise(b.grid, b.creatures[0]!, { x: 9.5, y: 3.5, radius: 5, source: 'stone' });
    for (let i = 0; i < 60 * 15; i++) {
      const input: TickInput = { moveX: Math.sin(i / 40) * 0.6, moveY: Math.cos(i / 30) * 0.6 };
      a.step(input);
      b.step(input);
      if (i % 60 === 0) expect(snapshot(a)).toBe(snapshot(b));
    }
    expect(snapshot(a)).toBe(snapshot(b));
  });
});
