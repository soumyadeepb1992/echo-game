import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { runBotRoute } from '../../src/sim/bot';
import { parseLevel } from '../../src/sim/level';
import { validateLevel } from '../../src/sim/validate';

describe.each(LEVELS.map((l) => [l.data.id, l] as const))('level %s', (_id, lvl) => {
  it('passes validation', () => {
    expect(validateLevel(lvl)).toEqual([]);
  });

  it('is completed by its bot route without being caught', () => {
    const result = runBotRoute(lvl, 'ci');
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

describe('level ids', () => {
  it('are unique, and twists are unique', () => {
    const ids = LEVELS.map((l) => l.data.id);
    const twists = LEVELS.map((l) => l.data.twist);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(twists).size).toBe(twists.length);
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
