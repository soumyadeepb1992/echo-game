import { describe, expect, it } from 'vitest';
import { parseLevel, type LevelData } from '../../src/sim/level';
import { computeReveal } from '../../src/sim/reveal';
import { NO_INPUT, Simulation, type SimEvent, type TickInput } from '../../src/sim/simulation';
import { TUNING } from '../../src/sim/tuning';
import { validateLevel } from '../../src/sim/validate';
import { buildWallSegments } from '../../src/sim/walls';
import { grid } from './helpers';

function lvl(tiles: string[], extra: Partial<LevelData> = {}) {
  return parseLevel({
    id: 'objects',
    name: 'Objects',
    twist: 'A level made for a unit test.',
    par: 3,
    tiles,
    creatures: [],
    botRoute: [{ do: 'ping' }],
    ...extra,
  });
}

function run(sim: Simulation, ticks: number, input: TickInput = NO_INPUT): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...sim.step(input));
  return events;
}

const of = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

const RIGHT: TickInput = { moveX: 0.65, moveY: 0 };
const SNEAK_RIGHT: TickInput = { moveX: 0.35, moveY: 0 };

describe('water', () => {
  it('makes even sneaking steps splash loudly', () => {
    const sim = new Simulation(lvl(['##########', '#P~~~~~~E#', '##########']), 1);
    const steps = of(run(sim, 120, SNEAK_RIGHT), 'footstep');
    expect(steps.length).toBeGreaterThan(0);
    for (const s of steps) {
      expect(s.water).toBe(true);
      expect(s.radius).toBe(TUNING.noise.splash);
    }
  });
});

describe('hiding alcove', () => {
  it('hides a still player from a creature walking right through', () => {
    const level = lvl(['####h#####', '#...P....#', '#.......E#', '##########'], {
      creatures: [
        {
          kind: 'listener',
          patrol: [
            [8, 1],
            [4, 0],
          ],
        },
      ],
    });
    const sim = new Simulation(level, 1);
    run(sim, 40, { moveX: 0, moveY: -0.65 });
    run(sim, 5);
    expect(sim.grid.tileAtPoint(sim.player.x, sim.player.y)).toBe(3);
    expect(sim.player.hidden).toBe(true);
    const events = run(sim, 60 * 20);
    expect(of(events, 'footstep').some((e) => e.who === 'creature')).toBe(true);
    expect(sim.status).toBe('playing');
  });

  it('silences footsteps inside', () => {
    const sim = new Simulation(lvl(['#####', '#Phh#', '#..E#', '#####']), 1);
    expect(of(run(sim, 50, SNEAK_RIGHT), 'footstep')).toEqual([]);
  });
});

describe('echo stones', () => {
  const tiles = [
    '##############',
    '#Po..........#',
    '#............#',
    '#...........E#',
    '##############',
  ];

  it('are picked up, thrown, land with a noise and light the walls near them', () => {
    const sim = new Simulation(lvl(tiles), 1);
    expect(sim.stonesCarried).toBe(0);
    const pick = of(run(sim, 30, RIGHT), 'pickup');
    expect(pick).toEqual([expect.objectContaining({ kind: 'stone' })]);
    expect(sim.stonesCarried).toBe(1);
    const thrown = run(sim, 1, { ...NO_INPUT, throw: { x: 9.5, y: 2.5 } });
    expect(of(thrown, 'stone-thrown')).toHaveLength(1);
    expect(sim.stonesCarried).toBe(0);
    const landed = of(run(sim, 60), 'stone-landed');
    expect(landed).toHaveLength(1);
    expect(landed[0]).toMatchObject({ noiseRadius: TUNING.noise.stone });
    expect(landed[0]?.x).toBeCloseTo(9.5, 1);
    expect(landed[0]?.pieces.length).toBeGreaterThan(0);
  });

  it('cannot be thrown when you have none', () => {
    const sim = new Simulation(lvl(tiles), 1);
    expect(of(run(sim, 1, { ...NO_INPUT, throw: { x: 9, y: 2 } }), 'stone-thrown')).toEqual([]);
  });

  it('stop at a wall and never fly further than the maximum range', () => {
    const sim = new Simulation(lvl(tiles, { startStones: 2 }), 1);
    run(sim, 1, { ...NO_INPUT, throw: { x: 1.5, y: -20 } });
    run(sim, 1, NO_INPUT);
    const [up] = sim.stones;
    expect(up?.toY).toBeGreaterThan(1);
    run(sim, 60);
    run(sim, 1, { ...NO_INPUT, throw: { x: 40, y: 1.5 } });
    const [far] = sim.stones;
    expect(
      Math.hypot((far?.toX ?? 0) - sim.player.x, (far?.toY ?? 0) - sim.player.y),
    ).toBeLessThanOrEqual(TUNING.stone.maxRange + 1e-9);
  });

  it('lure a Listener to where they land', () => {
    const level = lvl(tiles, {
      startStones: 1,
      creatures: [{ kind: 'listener', patrol: [[9, 3]] }],
    });
    const sim = new Simulation(level, 1);
    const events = run(sim, 1, { ...NO_INPUT, throw: { x: 6.5, y: 1.5 } });
    events.push(...run(sim, 60));
    expect(of(events, 'creature-alerted')[0]).toMatchObject({ x: 6.5, y: 1.5 });
  });
});

describe('levers and doors', () => {
  const tiles = ['#########', '#P.l#...#', '#...D..E#', '#########'];
  const levers = [{ at: [3, 1] as [number, number], doors: [[4, 2] as [number, number]] }];

  it('a lever opens its door with a loud clank, and the walls change', () => {
    const level = lvl(tiles, { levers });
    const sim = new Simulation(level, 1);
    expect(sim.grid.isSolid(4, 2)).toBe(true);
    const wallsBefore = sim.walls.length;
    const events = run(sim, 60, RIGHT);
    expect(of(events, 'lever')).toHaveLength(1);
    expect(of(events, 'doors-changed')[0]?.opened).toEqual([[4, 2]]);
    expect(sim.grid.isSolid(4, 2)).toBe(false);
    expect(sim.walls.length).not.toBe(wallsBefore);
    expect(level.grid.isSolid(4, 2)).toBe(true); // the shared level is untouched
  });

  it('keeps wall keys stable for walls the door did not touch', () => {
    const g = grid(...tiles);
    const before = computeReveal(g, buildWallSegments(g), 2.5, 2.5, 3).map((p) => p.key);
    const opened = g.clone();
    opened.setSolid(4, 2, false);
    const after = new Set(
      computeReveal(opened, buildWallSegments(opened), 2.5, 2.5, 3).map((p) => p.key),
    );
    const kept = before.filter((k) => after.has(k));
    expect(kept.length).toBeGreaterThan(before.length / 2);
  });
});

describe('keys and locked doors', () => {
  const tiles = ['#########', '#Pk.X..E#', '#########'];

  it('the door opens only with a key, which is used up', () => {
    const sim = new Simulation(lvl(['#########', '#P..X..E#', '#########']), 1);
    run(sim, 120, RIGHT);
    expect(sim.player.x).toBeLessThan(4);
    const withKey = new Simulation(lvl(tiles), 1);
    const events = run(withKey, 200, RIGHT);
    expect(of(events, 'pickup')[0]).toMatchObject({ kind: 'key' });
    expect(of(events, 'unlocked')).toHaveLength(1);
    expect(withKey.keysCarried).toBe(0);
    expect(withKey.status).toBe('escaped');
  });
});

describe('crystal walls', () => {
  it('reflect a pulse round a corner, once', () => {
    // From P the side room beyond the corner is hidden; the crystal at the end shows it.
    // The pillar's far side faces away from P; the crystal wall on the right shows it.
    const g = grid(
      '###########',
      '#P........C',
      '#.........C',
      '#...##....C',
      '#...##....C',
      '#.........C',
      '###########',
    );
    const walls = buildWallSegments(g);
    const pieces = computeReveal(g, walls, 1.5, 1.5, 16);
    expect(pieces.some((p) => p.material === 'crystal')).toBe(true);
    const behindPillar = pieces.filter((p) => p.reflected && p.ax === 6 && p.bx === 6);
    expect(behindPillar.length).toBeGreaterThan(0);
    const direct = pieces.filter((p) => !p.reflected).map((p) => p.key);
    for (const p of pieces.filter((x) => x.reflected)) expect(direct).not.toContain(p.key);
  });
});

describe('checkpoints', () => {
  const tiles = ['###############', '#P.o..c......E#', '###############'];

  it('restart you at the last beacon with what you carried there', () => {
    const level = lvl(tiles, { creatures: [{ kind: 'listener', patrol: [[11, 1]] }] });
    const sim = new Simulation(level, 1);
    const events = run(sim, 60 * 5, RIGHT);
    expect(of(events, 'checkpoint')).toHaveLength(1);
    expect(sim.status).toBe('caught');
    expect(sim.stonesCarried).toBe(1);
    sim.restartFromCheckpoint();
    expect(sim.player).toMatchObject({ x: 6.5, y: 1.5 });
    expect(sim.stonesCarried).toBe(1);
  });

  it('undo what happened after the beacon', () => {
    const level = lvl(['###############', '#P.c..o......E#', '###############'], {
      creatures: [{ kind: 'listener', patrol: [[11, 1]] }],
    });
    const sim = new Simulation(level, 1);
    run(sim, 60 * 5, RIGHT);
    expect(sim.status).toBe('caught');
    sim.restartFromCheckpoint();
    expect(sim.stonesCarried).toBe(0);
    expect(sim.isItemPresent(level.items[0]!.id)).toBe(true);
  });
});

describe('flood', () => {
  const tiles = ['#####', '#.E.#', '#...#', '#...#', '#...#', '#.P.#', '#...#', '#####'];

  it('rises after its delay and catches a player who stays', () => {
    const level = lvl(tiles, { flood: { fromRow: 6, rowsPerSecond: 1, delaySeconds: 1 } });
    const sim = new Simulation(level, 1);
    expect(sim.floodLevel).toBe(7);
    run(sim, 60);
    expect(sim.floodLevel).toBe(7);
    const events = run(sim, 60 * 3);
    expect(of(events, 'caught')[0]).toMatchObject({ cause: 'flood' });
  });

  it('is outrun by a player heading for the exit', () => {
    const level = lvl(tiles, { flood: { fromRow: 6, rowsPerSecond: 1, delaySeconds: 1 } });
    const sim = new Simulation(level, 1);
    run(sim, 60 * 3, { moveX: 0, moveY: -1 });
    expect(sim.status).toBe('escaped');
  });
});

describe('fireflies', () => {
  it('are collected', () => {
    const sim = new Simulation(lvl(['#######', '#Pf..E#', '#######']), 1);
    run(sim, 30, RIGHT);
    expect(sim.firefliesCollected).toBe(1);
  });
});

describe('validateLevel (objects)', () => {
  it('reports unlinked doors, missing keys and unreachable fireflies', () => {
    const errors = validateLevel(lvl(['#########', '#P.D.X.E#', '#########', '##f######'], {}));
    expect(errors).toContain('door 3,1 has no lever');
    expect(errors).toContain('1 locked doors but only 0 keys');
    expect(errors.some((e) => e.startsWith('firefly at 2,3'))).toBe(true);
  });

  it('reports levers without an entry and links to non-doors', () => {
    const errors = validateLevel(
      lvl(['########', '#P.l..E#', '########'], { levers: [{ at: [2, 1], doors: [[4, 1]] }] }),
    );
    expect(errors).toContain('lever 3,1 has no entry in "levers"');
    expect(errors.some((e) => e.includes('which is not a door'))).toBe(true);
  });
});
