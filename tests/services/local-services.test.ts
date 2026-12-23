import { describe, expect, it } from 'vitest';
import { AuthNotAvailableError } from '../../src/services/auth/AuthService';
import {
  LocalAuthService,
  newGuestId,
  PROFILE_KEY,
  sanitizeUser,
} from '../../src/services/auth/LocalAuthService';
import {
  generateGuestName,
  LocalProfileService,
} from '../../src/services/profile/LocalProfileService';
import { validateUsername } from '../../src/services/profile/username';
import {
  LocalProgressStore,
  PROGRESS_KEY,
  sanitizeProgress,
} from '../../src/services/progress/LocalProgressStore';
import { starsFor } from '../../src/services/progress/stars';
import { memoryStore } from '../../src/services/storage';
import { STRINGS, starText, t } from '../../src/ui/strings';
import { fitCave, formatTime } from '../../src/ui/resultCard';

describe('guest profile (spec 11, phase 1)', () => {
  it('has no user until a name is saved, then keeps the same id when renamed', async () => {
    const store = memoryStore();
    const auth = new LocalAuthService(store);
    expect(await auth.getCurrentUser()).toBeNull();
    const a = await auth.saveGuest('Nova');
    expect(a).toMatchObject({ username: 'Nova', isGuest: true });
    const b = await auth.saveGuest('Nova_2');
    expect(b.id).toBe(a.id);
    expect((await new LocalAuthService(store).getCurrentUser())?.username).toBe('Nova_2');
  });

  it('ignores a damaged saved profile', async () => {
    expect(sanitizeUser({ id: 3 })).toBeNull();
    const auth = new LocalAuthService(memoryStore({ [PROFILE_KEY]: '{not json' }));
    expect(await auth.getCurrentUser()).toBeNull();
  });

  it('refuses sign-in until milestone 9', async () => {
    const auth = new LocalAuthService(memoryStore());
    await expect(auth.signInWithGoogle()).rejects.toBeInstanceOf(AuthNotAvailableError);
  });

  it('makes v4-shaped ids', () => {
    let i = 0;
    const id = newGuestId(() => ((i++ * 7) % 16) / 16);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('usernames', () => {
  it('saves only valid names', async () => {
    const profile = new LocalProfileService(new LocalAuthService(memoryStore()));
    expect(await profile.setUsername('ab')).toEqual({ ok: false, error: 'too_short' });
    expect(await profile.getUsername()).toBeNull();
    expect(await profile.setUsername('  Diver_7  ')).toEqual({ ok: true, username: 'Diver_7' });
    expect(await profile.getUsername()).toBe('Diver_7');
  });

  it('generates valid guest names like Diver_4821', () => {
    for (const r of [0, 0.5, 0.9999]) {
      const name = generateGuestName(() => r);
      expect(name).toMatch(/^Diver_\d{4}$/);
      expect(validateUsername(name).ok).toBe(true);
    }
  });
});

describe('progress store', () => {
  const result = { levelId: 'z1-01', stars: 2 as const, pings: 4, timeMs: 30_000, fireflies: 3 };

  it('records results, keeps the best and survives a reload', async () => {
    const store = memoryStore();
    const a = new LocalProgressStore(store, () => new Date('2026-12-23T10:00:00Z'));
    await a.recordLevelResult(result);
    await a.recordLevelResult({ ...result, stars: 1, pings: 3, timeMs: 40_000 });
    const loaded = await new LocalProgressStore(store).load();
    expect(loaded.levels['z1-01']).toMatchObject({
      stars: 2,
      bestPings: 3,
      bestTimeMs: 30_000,
      completions: 2,
    });
    expect(loaded.totalPings).toBe(7);
  });

  it('drops anything unreadable in saved progress', async () => {
    const p = sanitizeProgress({
      levels: { a: { stars: 9, bestPings: -1 }, b: 3 },
      totalPings: 'x',
    });
    expect(p.levels.a?.stars).toBe(0);
    expect(p.levels.a?.bestPings).toBe(0);
    expect(p.levels.b).toBeUndefined();
    expect(p.totalPings).toBe(0);
    const store = new LocalProgressStore(memoryStore({ [PROGRESS_KEY]: '][' }));
    expect((await store.load()).levels).toEqual({});
  });
});

describe('stars (spec 3.6)', () => {
  const run = { fireflies: 3, totalFireflies: 3, pings: 5, par: 5 };
  it('build on each other: escape, all fireflies, par', () => {
    expect(starsFor({ ...run, fireflies: 2 })).toBe(1);
    expect(starsFor({ ...run, fireflies: 2, pings: 1 })).toBe(1);
    expect(starsFor({ ...run, pings: 6 })).toBe(2);
    expect(starsFor(run)).toBe(3);
  });
});

describe('strings', () => {
  it('fill placeholders and are never empty', () => {
    expect(t('map.stars', { n: 4, total: 15 })).toBe('★ 4 of 15');
    expect(starText(2)).toBe('★★☆');
    for (const [key, value] of Object.entries(STRINGS)) expect(value.trim(), key).not.toBe('');
  });
});

describe('result card', () => {
  it('formats times', () => {
    expect(formatTime(65_400)).toBe('1:05');
  });

  it('fits the cave inside its box, centred', () => {
    const fit = fitCave([{ ax: 0, ay: 0, bx: 10, by: 20 }], [], { x: 0, y: 0, w: 100, h: 100 });
    expect(fit.scale).toBe(5);
    expect(fit.ox).toBe(25);
    expect(fit.oy).toBe(0);
  });
});
