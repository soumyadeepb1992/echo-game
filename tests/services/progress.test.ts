import { describe, expect, it } from 'vitest';
import {
  emptyProgress,
  type LevelProgress,
  type ProgressSnapshot,
} from '../../src/services/progress/ProgressStore';
import {
  applyDailyCompletion,
  applyLevelResult,
  daysBetween,
  mergeLevelProgress,
  mergeProgress,
} from '../../src/services/progress/merge';

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-02T10:00:00.000Z';

const lp = (over: Partial<LevelProgress> = {}): LevelProgress => ({
  levelId: 'z1-l1',
  stars: 1,
  bestPings: 10,
  bestTimeMs: 60_000,
  bestFireflies: 1,
  completions: 1,
  updatedAt: T1,
  ...over,
});

describe('applyLevelResult', () => {
  it('creates a record from the first result', () => {
    const r = applyLevelResult(
      undefined,
      { levelId: 'z1-l1', stars: 2, pings: 9, timeMs: 50_000, fireflies: 3 },
      T1,
    );
    expect(r).toEqual(lp({ stars: 2, bestPings: 9, bestTimeMs: 50_000, bestFireflies: 3 }));
  });

  it('keeps the best of each field independently', () => {
    const r = applyLevelResult(
      lp({ stars: 3, bestPings: 8 }),
      { levelId: 'z1-l1', stars: 1, pings: 12, timeMs: 40_000, fireflies: 0 },
      T2,
    );
    expect(r).toEqual(
      lp({
        stars: 3,
        bestPings: 8,
        bestTimeMs: 40_000,
        bestFireflies: 1,
        completions: 2,
        updatedAt: T2,
      }),
    );
  });
});

describe('mergeProgress', () => {
  const a: ProgressSnapshot = {
    ...emptyProgress(),
    levels: { 'z1-l1': lp({ stars: 3, bestPings: 12 }), 'z1-l2': lp({ levelId: 'z1-l2' }) },
    totalPings: 100,
  };
  const b: ProgressSnapshot = {
    ...emptyProgress(),
    levels: {
      'z1-l1': lp({ stars: 1, bestPings: 7, updatedAt: T2 }),
      'z1-l3': lp({ levelId: 'z1-l3' }),
    },
    totalPings: 40,
  };

  it('keeps the best per level and the union of levels', () => {
    const m = mergeProgress(a, b);
    expect(Object.keys(m.levels).sort()).toEqual(['z1-l1', 'z1-l2', 'z1-l3']);
    expect(m.levels['z1-l1']).toEqual(lp({ stars: 3, bestPings: 7, updatedAt: T2 }));
    expect(m.totalPings).toBe(100);
  });

  it('is commutative for level data', () => {
    expect(mergeProgress(a, b).levels).toEqual(mergeProgress(b, a).levels);
  });

  it('mergeLevelProgress is idempotent', () => {
    const x = lp({ stars: 2 });
    expect(mergeLevelProgress(x, x)).toEqual(x);
  });

  it('keeps the most recent daily streak and the best ever', () => {
    const m = mergeProgress(
      { ...a, daily: { current: 5, best: 9, lastCompletedDay: '2026-12-01' } },
      { ...b, daily: { current: 2, best: 2, lastCompletedDay: '2026-12-03' } },
    );
    expect(m.daily).toEqual({ current: 2, best: 9, lastCompletedDay: '2026-12-03' });
  });
});

describe('Daily Dive streak', () => {
  it('counts days between UTC dates, across months and years', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2); // leap year
  });

  it('starts, extends, ignores repeats and resets after a missed day', () => {
    let s = emptyProgress().daily;
    s = applyDailyCompletion(s, '2026-12-20');
    expect(s).toEqual({ current: 1, best: 1, lastCompletedDay: '2026-12-20' });
    s = applyDailyCompletion(s, '2026-12-21');
    s = applyDailyCompletion(s, '2026-12-21');
    expect(s).toEqual({ current: 2, best: 2, lastCompletedDay: '2026-12-21' });
    s = applyDailyCompletion(s, '2026-12-23');
    expect(s).toEqual({ current: 1, best: 2, lastCompletedDay: '2026-12-23' });
  });
});
