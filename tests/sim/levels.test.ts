import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { runBotRoute } from '../../src/sim/bot';
import { parseLevel, type BotStep } from '../../src/sim/level';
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

  it('plays out identically every time', () => {
    const a = runBotRoute(lvl, 'ci');
    const b = runBotRoute(lvl, 'ci');
    expect(a.ticks).toBe(b.ticks);
    expect(a.events).toEqual(b.events);
  });
});

describe('the level set', () => {
  it('has five zone-1 levels with unique ids and twists', () => {
    expect(LEVELS).toHaveLength(5);
    expect(validateLevelSet(LEVELS)).toEqual([]);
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

  it.each([
    ['z1-02-soft-steps', 'walking past the Sleeper wakes it', walkEverywhere],
    ['z1-04-stones-throw', 'the guard must be lured away', noStones],
    ['z1-05-two-hunters', 'the hunters must be split', noStones],
  ] as const)('%s: %s', (id, _why, change) => {
    const lvl = byId(id);
    for (const seed of ['ci', 'a', 'b']) {
      expect(runBotRoute(lvl, seed, change(lvl.data.botRoute)).outcome).toBe('caught');
    }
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
