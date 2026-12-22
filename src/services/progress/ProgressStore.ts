/**
 * Progress persistence boundary (spec section 11).
 * Phase 1: LocalProgressStore (Capacitor Preferences). Phase 2: a cloud store that syncs and
 * merges with the local one (see mergeProgress). Game code depends only on this interface.
 */

export type StarCount = 0 | 1 | 2 | 3;

/** One finished attempt at a level, as reported by the game. */
export interface LevelResult {
  readonly levelId: string;
  readonly stars: StarCount;
  readonly pings: number;
  readonly timeMs: number;
  readonly fireflies: number;
}

/** The best results recorded for a level. Each field is the best seen, possibly from different runs. */
export interface LevelProgress {
  readonly levelId: string;
  readonly stars: StarCount;
  readonly bestPings: number;
  readonly bestTimeMs: number;
  readonly bestFireflies: number;
  readonly completions: number;
  readonly updatedAt: string; // ISO-8601
}

/** Daily Dive streak (spec: Daily Dive). Days are UTC dates, "YYYY-MM-DD". */
export interface DailyStreak {
  readonly current: number;
  readonly best: number;
  readonly lastCompletedDay: string | null;
}

export interface ProgressSnapshot {
  /** Schema version, bumped with a migration whenever the shape changes. */
  readonly version: 1;
  readonly levels: Readonly<Record<string, LevelProgress>>;
  readonly daily: DailyStreak;
  readonly totalPings: number;
}

export interface ProgressStore {
  load(): Promise<ProgressSnapshot>;
  /** Records a finished level and returns the updated best for that level. */
  recordLevelResult(result: LevelResult): Promise<LevelProgress>;
  /** Records a completed Daily Dive for `day` (UTC "YYYY-MM-DD") and returns the new streak. */
  recordDailyDive(day: string, result: LevelResult): Promise<DailyStreak>;
  /** Replaces everything (used when merging guest progress into an account). */
  replace(snapshot: ProgressSnapshot): Promise<void>;
  clear(): Promise<void>;
}

export function emptyProgress(): ProgressSnapshot {
  return {
    version: 1,
    levels: {},
    daily: { current: 0, best: 0, lastCompletedDay: null },
    totalPings: 0,
  };
}
