import type {
  DailyStreak,
  LevelProgress,
  LevelResult,
  ProgressSnapshot,
  StarCount,
} from './ProgressStore';

/** Pure progress rules shared by the local store now and the cloud merge in milestone 9. */

const maxStars = (a: StarCount, b: StarCount): StarCount => (a >= b ? a : b);
const later = (a: string, b: string): string => (a >= b ? a : b);

/** Folds one result into the best-so-far for its level. */
export function applyLevelResult(
  previous: LevelProgress | undefined,
  result: LevelResult,
  nowIso: string,
): LevelProgress {
  if (!previous) {
    return {
      levelId: result.levelId,
      stars: result.stars,
      bestPings: result.pings,
      bestTimeMs: result.timeMs,
      bestFireflies: result.fireflies,
      completions: 1,
      updatedAt: nowIso,
    };
  }
  return {
    levelId: previous.levelId,
    stars: maxStars(previous.stars, result.stars),
    bestPings: Math.min(previous.bestPings, result.pings),
    bestTimeMs: Math.min(previous.bestTimeMs, result.timeMs),
    bestFireflies: Math.max(previous.bestFireflies, result.fireflies),
    completions: previous.completions + 1,
    updatedAt: nowIso,
  };
}

/** Best-of merge of two records for the same level (guest → account, or device ↔ cloud). */
export function mergeLevelProgress(a: LevelProgress, b: LevelProgress): LevelProgress {
  return {
    levelId: a.levelId,
    stars: maxStars(a.stars, b.stars),
    bestPings: Math.min(a.bestPings, b.bestPings),
    bestTimeMs: Math.min(a.bestTimeMs, b.bestTimeMs),
    bestFireflies: Math.max(a.bestFireflies, b.bestFireflies),
    completions: Math.max(a.completions, b.completions),
    updatedAt: later(a.updatedAt, b.updatedAt),
  };
}

function mergeStreak(a: DailyStreak, b: DailyStreak): DailyStreak {
  // The streak belongs to whichever side completed most recently; ties keep the longer streak.
  const aDay = a.lastCompletedDay ?? '';
  const bDay = b.lastCompletedDay ?? '';
  const recent = aDay > bDay ? a : bDay > aDay ? b : a.current >= b.current ? a : b;
  return { ...recent, best: Math.max(a.best, b.best, recent.current) };
}

/** Merges two snapshots keeping the best result per level. Commutative for level data. */
export function mergeProgress(a: ProgressSnapshot, b: ProgressSnapshot): ProgressSnapshot {
  const levels: Record<string, LevelProgress> = { ...a.levels };
  for (const [id, progress] of Object.entries(b.levels)) {
    const existing = levels[id];
    levels[id] = existing ? mergeLevelProgress(existing, progress) : progress;
  }
  return {
    version: 1,
    levels,
    daily: mergeStreak(a.daily, b.daily),
    totalPings: Math.max(a.totalPings, b.totalPings),
  };
}

/** Days between two UTC "YYYY-MM-DD" dates (b − a). */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** The streak as it stands on `today`: it is broken once a whole day passes without a dive. */
export function liveStreak(streak: DailyStreak, today: string): number {
  if (streak.lastCompletedDay === null) return 0;
  return daysBetween(streak.lastCompletedDay, today) <= 1 ? streak.current : 0;
}

/** Updates the Daily Dive streak for a completion on `day`. Same-day repeats don't count twice. */
export function applyDailyCompletion(streak: DailyStreak, day: string): DailyStreak {
  if (streak.lastCompletedDay === null) {
    return { current: 1, best: Math.max(streak.best, 1), lastCompletedDay: day };
  }
  const gap = daysBetween(streak.lastCompletedDay, day);
  if (gap <= 0) return streak; // already counted today (or a clock moved backwards)
  const current = gap === 1 ? streak.current + 1 : 1;
  return { current, best: Math.max(streak.best, current), lastCompletedDay: day };
}
