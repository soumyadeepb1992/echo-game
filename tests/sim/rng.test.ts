import { describe, expect, it } from 'vitest';
import { Rng, hashSeed } from '../../src/sim/rng';

const take = (rng: Rng, n: number): number[] => Array.from({ length: n }, () => rng.nextUint32());

describe('Rng', () => {
  it('is deterministic for the same seed', () => {
    expect(take(new Rng('level-1'), 50)).toEqual(take(new Rng('level-1'), 50));
    expect(take(new Rng(42), 50)).toEqual(take(new Rng(42), 50));
  });

  it('diverges for different seeds, including adjacent ones', () => {
    expect(take(new Rng(1), 10)).not.toEqual(take(new Rng(2), 10));
    expect(take(new Rng('2026-12-22'), 10)).not.toEqual(take(new Rng('2026-12-23'), 10));
  });

  it('treats numeric and string seeds consistently', () => {
    expect(take(new Rng(7), 5)).toEqual(take(new Rng('7'), 5));
  });

  it('matches golden values (changing the algorithm breaks replays and daily seeds)', () => {
    expect(hashSeed('echo')).toEqual(GOLDEN_HASH_ECHO);
    expect(take(new Rng('echo'), 4)).toEqual(GOLDEN_SEQUENCE_ECHO);
  });

  it('next() stays in [0, 1)', () => {
    const rng = new Rng('bounds');
    for (let i = 0; i < 10_000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int() covers the whole range roughly uniformly', () => {
    const rng = new Rng('uniform');
    const counts = new Array<number>(6).fill(0);
    const n = 60_000;
    for (let i = 0; i < n; i++) {
      const v = rng.int(0, 6);
      expect(Number.isInteger(v)).toBe(true);
      counts[v] = (counts[v] ?? 0) + 1;
    }
    for (const c of counts) expect(Math.abs(c - n / 6)).toBeLessThan((n / 6) * 0.05);
  });

  it('int() rejects bad bounds', () => {
    const rng = new Rng(1);
    expect(() => rng.int(3, 3)).toThrow(RangeError);
    expect(() => rng.int(0, 2.5)).toThrow(RangeError);
  });

  it('range(), chance() and pick() behave', () => {
    const rng = new Rng('misc');
    for (let i = 0; i < 1000; i++) {
      const v = rng.range(-2, 3);
      expect(v).toBeGreaterThanOrEqual(-2);
      expect(v).toBeLessThan(3);
    }
    expect(rng.chance(0)).toBe(false);
    expect(rng.chance(1)).toBe(true);
    expect(['a', 'b', 'c']).toContain(rng.pick(['a', 'b', 'c']));
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('shuffle() is a deterministic permutation', () => {
    const a = new Rng('shuffle').shuffle([1, 2, 3, 4, 5, 6, 7, 8]);
    const b = new Rng('shuffle').shuffle([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(a).toEqual(b);
    expect([...a].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('state round-trips exactly', () => {
    const rng = new Rng('state');
    take(rng, 17);
    const restored = Rng.fromState(rng.getState());
    expect(take(restored, 20)).toEqual(take(rng, 20));
  });

  it('fork() is deterministic and independent of the parent stream', () => {
    const p1 = new Rng('parent');
    const p2 = new Rng('parent');
    const c1 = p1.fork('creature-1');
    const c2 = p2.fork('creature-1');
    expect(take(c1, 10)).toEqual(take(c2, 10));
    expect(take(p1, 10)).toEqual(take(p2, 10));
    expect(take(new Rng('parent').fork('a'), 5)).not.toEqual(take(new Rng('parent').fork('b'), 5));
  });
});

// Recorded from the reference implementation. Do not update unless you mean to change every seed.
const GOLDEN_HASH_ECHO = [1254887804, 3095855588, 1403201474, 886965427];
const GOLDEN_SEQUENCE_ECHO = [1964472054, 1787957447, 548773043, 1623428761];
