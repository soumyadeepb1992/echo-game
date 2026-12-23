import { describe, expect, it } from 'vitest';
import { runBotRoute } from '../../src/sim/bot';
import {
  buildDailyCandidate,
  DAILY_BOT_SECONDS,
  DAILY_TWISTS,
  dailyDive,
  nextDay,
  utcDay,
  type DailyDive,
} from '../../src/sim/daily';
import type { BotStep } from '../../src/sim/level';
import { Rng } from '../../src/sim/rng';
import { validateLevel } from '../../src/sim/validate';

const FIRST_DAY = '2026-12-20';
const year: DailyDive[] = [];
for (let day = FIRST_DAY, i = 0; i < 365; i++, day = nextDay(day)) year.push(dailyDive(day));

const fireflies = (events: readonly { type: string; kind?: string }[]): number =>
  events.filter((e) => e.type === 'pickup' && e.kind === 'firefly').length;

describe('Daily Dive days', () => {
  it('uses the UTC date', () => {
    expect(utcDay(Date.parse('2026-12-23T23:59:59Z'))).toBe('2026-12-23');
    expect(utcDay(Date.parse('2026-12-24T00:00:00Z'))).toBe('2026-12-24');
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
  });

  it('gives the same level for the same day', () => {
    const a = buildDailyCandidate('2027-03-01', 'guards', new Rng('daily:2027-03-01:0'));
    const b = buildDailyCandidate('2027-03-01', 'guards', new Rng('daily:2027-03-01:0'));
    expect(a).toEqual(b);
    expect(dailyDive('2027-03-01').level.data.tiles).toEqual(year[71]?.level.data.tiles);
  });
});

describe('365 consecutive Daily Dives (spec 6.1)', () => {
  it('are all generated without the fallback cave', () => {
    expect(year.filter((d) => d.attempt < 0).map((d) => d.day)).toEqual([]);
  });

  it('are all valid levels with three fireflies and a twist', () => {
    for (const d of year) {
      expect(validateLevel(d.level), d.day).toEqual([]);
      expect(
        d.level.items.filter((i) => i.kind === 'firefly'),
        d.day,
      ).toHaveLength(3);
      expect(d.level.data.twist.length, d.day).toBeGreaterThan(8);
    }
  });

  it('are all completed by their bot route with three stars, on several seeds', () => {
    for (const d of year) {
      for (const seed of [d.day, 'other seed']) {
        const r = runBotRoute(d.level, seed);
        expect(r.outcome, `${d.day} ${seed}`).toBe('escaped');
        expect(fireflies(r.events), d.day).toBe(3);
        expect(r.pings, d.day).toBeLessThanOrEqual(d.level.data.par);
      }
    }
  });

  it('take the bot 25–110 seconds (about 1–3 minutes for a person)', () => {
    for (const d of year) {
      expect(d.botSeconds, d.day).toBeGreaterThanOrEqual(DAILY_BOT_SECONDS.min);
      expect(d.botSeconds, d.day).toBeLessThanOrEqual(DAILY_BOT_SECONDS.max);
    }
  });

  it('use every twist in the pool', () => {
    const seen = new Set(year.map((d) => d.twist));
    expect([...seen].sort()).toEqual([...DAILY_TWISTS].sort());
  });
});

describe('daily twists matter', () => {
  const ofTwist = (t: DailyDive['twist']): DailyDive[] => year.filter((d) => d.twist === t);
  const walk = (route: readonly BotStep[]): BotStep[] =>
    route.map((s) => (s.do === 'goto' ? { ...s, pace: 'walk' } : s));

  it('guards: without the stones, the guard catches you', () => {
    for (const d of ofTwist('guards')) {
      const route = d.level.data.botRoute.filter((s) => s.do !== 'throw');
      expect(runBotRoute(d.level, d.day, route).outcome, d.day).toBe('caught');
    }
  });

  it('Sleepers on the way or at the exit: walking instead of sneaking wakes them', () => {
    for (const d of [...ofTwist('sleepers'), ...ofTwist('exitSleepers')]) {
      expect(runBotRoute(d.level, d.day, walk(d.level.data.botRoute)).outcome, d.day).toBe(
        'caught',
      );
    }
  });

  it('silent: the ping limit is par', () => {
    for (const d of ofTwist('silent')) expect(d.level.data.pingLimit).toBe(d.level.data.par);
  });

  it('dark: no glow moss; crystal: crystal walls; flooded: water; mimic: a Mimic', () => {
    const has = (d: DailyDive, c: string): boolean => d.level.data.tiles.some((r) => r.includes(c));
    for (const d of ofTwist('dark')) expect(has(d, 'm'), d.day).toBe(false);
    for (const d of ofTwist('crystal')) expect(has(d, 'C'), d.day).toBe(true);
    for (const d of ofTwist('flooded')) expect(has(d, '~'), d.day).toBe(true);
    for (const d of ofTwist('mimic')) {
      expect(
        d.level.data.creatures.some((c) => c.kind === 'mimic'),
        d.day,
      ).toBe(true);
    }
  });
});
