import type { User } from './auth/AuthService';
import { LocalAuthService } from './auth/LocalAuthService';
import { LocalProfileService } from './profile/LocalProfileService';
import { LocalProgressStore } from './progress/LocalProgressStore';
import {
  emptyProgress,
  type LevelProgress,
  type LevelResult,
  type ProgressSnapshot,
} from './progress/ProgressStore';
import { preferencesStore } from './storage';

/**
 * The player's profile and progress, loaded once at start-up and kept in memory so screens can
 * read them synchronously. Writes go through the services (spec 11); milestone 9 swaps in the
 * Supabase implementations behind `VITE_AUTH_BACKEND` without touching the screens.
 */
const auth = new LocalAuthService(preferencesStore);
export const services = {
  auth,
  profile: new LocalProfileService(auth),
  progress: new LocalProgressStore(preferencesStore),
};

export const meta: { user: User | null; progress: ProgressSnapshot } = {
  user: null,
  progress: emptyProgress(),
};

export async function loadMeta(): Promise<void> {
  meta.user = await services.auth.getCurrentUser();
  meta.progress = await services.progress.load();
}

/** Saves a finished level and returns its previous best (undefined the first time). */
export async function recordLevel(result: LevelResult): Promise<LevelProgress | undefined> {
  const before = meta.progress.levels[result.levelId];
  await services.progress.recordLevelResult(result);
  meta.progress = await services.progress.load();
  return before;
}

/** Saves a finished Daily Dive (streak and the day's best); returns the previous best that day. */
export async function recordDaily(
  day: string,
  result: LevelResult,
): Promise<LevelProgress | undefined> {
  const before = meta.progress.levels[result.levelId];
  await services.progress.recordDailyDive(day, result);
  meta.progress = await services.progress.load();
  return before;
}

/** Saves the chosen (or generated) username; the name must already be valid. */
export async function saveUsername(name: string): Promise<User> {
  meta.user = await services.auth.saveGuest(name);
  return meta.user;
}

/** Total stars across the given levels. */
export function totalStars(levelIds: readonly string[]): number {
  return levelIds.reduce((s, id) => s + (meta.progress.levels[id]?.stars ?? 0), 0);
}
