import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { BotDriver, botPath, runBotRoute } from '../../src/sim/bot';
import { TileGrid } from '../../src/sim/grid';
import { parseLevel, type BotStep, type ParsedLevel } from '../../src/sim/level';
import { computeReveal } from '../../src/sim/reveal';
import { Simulation } from '../../src/sim/simulation';
import { buildWallSegments } from '../../src/sim/walls';
import { validateLevel, validateLevelSet } from '../../src/sim/validate';

describe.each(LEVELS.map((l) => [l.data.id, l] as const))('level %s', (_id, lvl) => {
  it('passes validation', () => {
    expect(validateLevel(lvl)).toEqual([]);
  });

  it('hides three fireflies (spec 3.6)', () => {
    expect(lvl.items.filter((i) => i.kind === 'firefly')).toHaveLength(3);
  });

  it.each(['ci', 'a', 'b', 'c'])('is completed by its bot route (seed %s)', (seed) => {
    const result = runBotRoute(lvl, seed);
    expect(result.outcome).toBe('escaped');
    expect(result.pings).toBeLessThanOrEqual(lvl.data.par);
  });

  it('can be finished with three stars: the bot route collects every firefly', () => {
    const result = runBotRoute(lvl, 'ci');
    const fireflies = result.events.filter((e) => e.type === 'pickup' && e.kind === 'firefly');
    expect(fireflies).toHaveLength(3);
  });

  it('plays out identically every time', () => {
    const a = runBotRoute(lvl, 'ci');
    const b = runBotRoute(lvl, 'ci');
    expect(a.ticks).toBe(b.ticks);
    expect(a.events).toEqual(b.events);
  });
});

describe('the level set', () => {
  it('has fifteen levels, five per zone, with unique ids and twists', () => {
    expect(LEVELS).toHaveLength(15);
    expect(validateLevelSet(LEVELS)).toEqual([]);
    for (const [zone, from] of [
      [1, 0],
      [2, 5],
      [3, 10],
    ] as const) {
      for (const l of LEVELS.slice(from, from + 5))
        expect(l.data.id.startsWith(`z${zone}-`)).toBe(true);
    }
  });
});

/** Each level's twist matters: the bot route without the key move fails (spec 1.1). */
describe('twists', () => {
  const byId = (id: string) => {
    const l = LEVELS.find((x) => x.data.id === id);
    if (!l) throw new Error(id);
    return l;
  };
  const walkEverywhere = (r: readonly BotStep[]): BotStep[] =>
    r.map((s) => (s.do === 'goto' ? { ...s, pace: 'walk' } : s));
  const noStones = (r: readonly BotStep[]): BotStep[] =>
    r.map((s) => (s.do === 'throw' ? { do: 'wait', ticks: 1 } : s));
  const noWaiting = (r: readonly BotStep[]): BotStep[] =>
    r.map((s) => (s.do === 'wait' ? { do: 'wait', ticks: 1 } : s));
  it.each([
    ['z1-02-soft-steps', 'walking past the Sleeper wakes it', walkEverywhere],
    ['z1-04-stones-throw', 'the guard must be lured away', noStones],
    ['z1-05-two-hunters', 'the hunters must be split', noStones],
    ['z2-07-lever-hall', 'the lever must wait until the hunter is far', noWaiting],
    ['z2-09-footprints', 'walking leaves a trail into the dead end', walkEverywhere],
    ['z3-13-echo-chamber', 'the guard must be lured from the exit', noStones],
    ['z3-13-echo-chamber', 'walking is heard across the hall', walkEverywhere],
    ['z3-14-silent-path', 'walking past the Sleepers wakes them', walkEverywhere],
    ['z3-15-the-deep', 'the hunter must pass the hidden player', noWaiting],
  ] as const)('%s: %s', (id, _why, change) => {
    const lvl = byId(id);
    for (const seed of ['ci', 'a', 'b']) {
      expect(runBotRoute(lvl, seed, change(lvl.data.botRoute)).outcome).toBe('caught');
    }
  });
});

describe('twists that need more than a changed route', () => {
  const byId = (id: string): ParsedLevel => {
    const l = LEVELS.find((x) => x.data.id === id);
    if (!l) throw new Error(id);
    return l;
  };

  it('z2-06-puddles: the straight way through the water wakes the Sleepers', () => {
    const lvl = byId('z2-06-puddles');
    const straight: BotStep[] = [{ do: 'ping' }, { do: 'goto', to: [8, 1], pace: 'sneak' }];
    for (const seed of ['ci', 'a', 'b'])
      expect(runBotRoute(lvl, seed, straight).outcome).toBe('caught');
  });

  it('z2-08-lockers: without the alcoves the hunters walk into you', () => {
    const lvl = byId('z2-08-lockers');
    const noAlcoves = parseLevel({
      ...lvl.data,
      tiles: lvl.data.tiles.map((row) => row.replaceAll('h', '.')),
    });
    for (const seed of ['ci', 'a', 'b'])
      expect(runBotRoute(noAlcoves, seed).outcome).toBe('caught');
  });

  it('z2-10-blackout-run: walking is too slow for the flood', () => {
    const lvl = byId('z2-10-blackout-run');
    const walk = lvl.data.botRoute.map((s) =>
      s.do === 'goto' && s.pace === 'run' ? { ...s, pace: 'walk' as const } : s,
    );
    for (const seed of ['ci', 'a', 'b']) {
      const r = runBotRoute(lvl, seed, walk);
      expect(r.events.find((e) => e.type === 'caught')).toMatchObject({ cause: 'flood' });
    }
  });

  it('z3-11-crystal-garden: the crystal walls light walls a ping could not reach', () => {
    const lvl = byId('z3-11-crystal-garden');
    const lit = (rows: readonly string[]) => {
      const grid = TileGrid.fromRows(rows);
      return computeReveal(grid, buildWallSegments(grid), 13.5, 5.5, 9);
    };
    const key = (p: { ax: number; ay: number; bx: number; by: number }) =>
      `${p.ax},${p.ay},${p.bx},${p.by}`;
    const plain = new Set(lit(lvl.data.tiles.map((row) => row.replaceAll('C', '#'))).map(key));
    const extra = lit(lvl.data.tiles).filter((p) => p.reflected && !plain.has(key(p)));
    expect(extra.length).toBeGreaterThanOrEqual(10);
  });

  it('z3-12-mimic: following the false call leads into the Mimic', () => {
    const lvl = byId('z3-12-mimic');
    const follow: BotStep[] = [
      { do: 'ping' },
      { do: 'goto', to: [9, 13], pace: 'walk', find: true },
      { do: 'goto', to: [4, 3], pace: 'walk', find: true },
    ];
    for (const seed of ['ci', 'a', 'b'])
      expect(runBotRoute(lvl, seed, follow).outcome).toBe('caught');
  });

  it('z3-14-silent-path: after three pings the sonar stays silent', () => {
    const lvl = byId('z3-14-silent-path');
    const sim = new Simulation(lvl, 'ci');
    const pings: BotStep[] = Array.from({ length: 5 }, () => ({ do: 'ping' }) as const);
    const bot = new BotDriver(pings);
    const denied: number[] = [];
    while (!bot.finished && sim.tick < 60 * 30) {
      for (const e of sim.step(bot.nextInput(sim)))
        if (e.type === 'ping-denied') denied.push(sim.tick);
      if (sim.pingsLeft === 0) break;
    }
    expect(sim.pingsUsed).toBe(3);
    expect(sim.pingsLeft).toBe(0);
    for (let i = 0; i < 120; i++) sim.step({ moveX: 0, moveY: 0, ping: { charge: 0 } });
    expect(sim.pingsUsed).toBe(3);
  });
});

describe('level options', () => {
  const base = {
    id: 'x',
    name: 'X',
    twist: 'Something new happens here.',
    par: 2,
    tiles: ['#########', '#P.....E#', '#########'],
    creatures: [],
    botRoute: [{ do: 'goto', to: [7, 1] }],
  };

  it('echo makes footsteps and pings carry further', () => {
    const run = (echo?: number) => {
      const sim = new Simulation(parseLevel({ ...base, echo }), 'ci');
      const events = [];
      for (let i = 0; i < 40; i++) events.push(...sim.step({ moveX: 0.65, moveY: 0 }));
      events.push(...sim.step({ moveX: 0, moveY: 0, ping: { charge: 0 } }));
      const step = events.find((e) => e.type === 'footstep');
      const ping = events.find((e) => e.type === 'ping');
      return {
        step: step?.type === 'footstep' ? step.radius : 0,
        ping: ping?.type === 'ping' ? ping.noiseRadius : 0,
      };
    };
    const plain = run();
    const loud = run(2);
    expect(loud.step).toBeCloseTo(plain.step * 2);
    expect(loud.ping).toBeCloseTo(plain.ping * 2);
  });

  it.each([
    [{ echo: 0.5 }, 'echo must be'],
    [{ echo: 'loud' }, 'echo must be'],
    [{ pingLimit: 0 }, 'pingLimit must be'],
    [{ pingLimit: 1.5 }, 'pingLimit must be'],
  ])('rejects %o', (patch, message) => {
    expect(() => parseLevel({ ...base, ...patch })).toThrow(message);
  });
});

describe('botPath', () => {
  it('walks round walls and prefers dry ground', () => {
    const grid = TileGrid.fromRows(['#######', '#.~~~.#', '#.#.#.#', '#.....#', '#######']);
    const path = botPath(grid, [1, 1], [5, 1]);
    expect(path).not.toBeNull();
    expect(path?.at(-1)).toEqual({ x: 5.5, y: 1.5 });
    // It goes down and round rather than splashing along the top row.
    expect(path?.some((p) => p.y > 2)).toBe(true);
  });

  it('returns null for an unreachable tile', () => {
    const grid = TileGrid.fromRows(['#####', '#.#.#', '#####']);
    expect(botPath(grid, [1, 1], [3, 1])).toBeNull();
  });
});

describe('parseLevel', () => {
  const base = {
    id: 'x',
    name: 'X',
    twist: 'Something new happens here.',
    par: 2,
    tiles: ['#####', '#P.E#', '#####'],
    creatures: [],
    botRoute: [{ do: 'goto', to: [3, 1] }],
  };

  it('accepts a minimal level', () => {
    expect(parseLevel(base).exit).toEqual({ x: 3.5, y: 1.5 });
  });

  it.each([
    [{ tiles: ['#####', '#P..#', '#####'] }, 'no exit'],
    [{ tiles: ['#####', '#PPE#', '#####'] }, 'more than one start'],
    [{ tiles: ['#####', '#P?E#', '#####'] }, "unknown tile '?'"],
    [{ tiles: ['#####', '#P.E', '#####'] }, 'row 1 has length 4'],
    [{ creatures: [{ kind: 'dragon', patrol: [[1, 1]] }] }, 'unknown creature kind'],
    [{ creatures: [{ kind: 'listener', patrol: [] }] }, 'patrol'],
    [{ botRoute: [{ do: 'fly' }] }, 'bad bot step'],
  ])('rejects %o', (patch, message) => {
    expect(() => parseLevel({ ...base, ...patch })).toThrow(message);
  });
});
