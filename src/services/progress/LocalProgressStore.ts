import { readJson, type KeyValueStore } from '../storage';
import { applyDailyCompletion, applyLevelResult } from './merge';
import {
  emptyProgress,
  type DailyStreak,
  type LevelProgress,
  type LevelResult,
  type ProgressSnapshot,
  type ProgressStore,
  type StarCount,
} from './ProgressStore';

export const PROGRESS_KEY = 'echo.progress.v1';

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
const stars = (v: unknown): StarCount => (v === 1 || v === 2 || v === 3 ? v : 0);

/** Checks saved progress field by field; anything unreadable is dropped, never trusted. */
export function sanitizeProgress(raw: unknown): ProgressSnapshot {
  const empty = emptyProgress();
  if (!raw || typeof raw !== 'object') return empty;
  const o = raw as Record<string, unknown>;
  const levels: Record<string, LevelProgress> = {};
  if (o.levels && typeof o.levels === 'object') {
    for (const [id, v] of Object.entries(o.levels as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const l = v as Record<string, unknown>;
      levels[id] = {
        levelId: id,
        stars: stars(l.stars),
        bestPings: num(l.bestPings, 0),
        bestTimeMs: num(l.bestTimeMs, 0),
        bestFireflies: num(l.bestFireflies, 0),
        completions: num(l.completions, 1),
        updatedAt: typeof l.updatedAt === 'string' ? l.updatedAt : new Date(0).toISOString(),
      };
    }
  }
  const d = (o.daily && typeof o.daily === 'object' ? o.daily : {}) as Record<string, unknown>;
  const daily: DailyStreak = {
    current: num(d.current, 0),
    best: num(d.best, 0),
    lastCompletedDay: typeof d.lastCompletedDay === 'string' ? d.lastCompletedDay : null,
  };
  return { version: 1, levels, daily, totalPings: num(o.totalPings, 0) };
}

/** Phase 1 (spec 11): progress saved on the device. */
export class LocalProgressStore implements ProgressStore {
  private cache: ProgressSnapshot | null = null;

  constructor(
    private readonly store: KeyValueStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async load(): Promise<ProgressSnapshot> {
    this.cache ??= sanitizeProgress(await readJson(this.store, PROGRESS_KEY));
    return this.cache;
  }

  private async save(next: ProgressSnapshot): Promise<void> {
    this.cache = next;
    await this.store.set(PROGRESS_KEY, JSON.stringify(next));
  }

  async recordLevelResult(result: LevelResult): Promise<LevelProgress> {
    const cur = await this.load();
    const level = applyLevelResult(cur.levels[result.levelId], result, this.now().toISOString());
    await this.save({
      ...cur,
      levels: { ...cur.levels, [result.levelId]: level },
      totalPings: cur.totalPings + result.pings,
    });
    return level;
  }

  async recordDailyDive(day: string, result: LevelResult): Promise<DailyStreak> {
    const cur = await this.load();
    const daily = applyDailyCompletion(cur.daily, day);
    // The day's best result is kept like a level's, so replays keep the best (spec 6.1).
    const best = applyLevelResult(cur.levels[result.levelId], result, this.now().toISOString());
    await this.save({
      ...cur,
      levels: { ...cur.levels, [result.levelId]: best },
      daily,
      totalPings: cur.totalPings + result.pings,
    });
    return daily;
  }

  async replace(snapshot: ProgressSnapshot): Promise<void> {
    await this.save(snapshot);
  }

  async clear(): Promise<void> {
    this.cache = emptyProgress();
    await this.store.remove(PROGRESS_KEY);
  }
}
