import type { StarCount } from './ProgressStore';

export interface RunSummary {
  readonly fireflies: number;
  readonly totalFireflies: number;
  readonly pings: number;
  readonly par: number;
}

/**
 * Stars for an escape (spec 3.6), each building on the last:
 * ★ escape; ★★ also all fireflies; ★★★ also par pings or fewer.
 */
export function starsFor(run: RunSummary): StarCount {
  if (run.fireflies < run.totalFireflies) return 1;
  return run.pings <= run.par ? 3 : 2;
}
