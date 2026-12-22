import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { CAUGHT_LEVEL, CAUGHT_ROUTE, momentReached } from '../../src/game/debug/capture';
import { runBotRoute } from '../../src/sim/bot';

describe('capture mode', () => {
  const sim = { tick: 120, pingsUsed: 2, stonesThrown: 1, status: 'playing' };

  it('recognises each kind of moment', () => {
    expect(momentReached(null, sim)).toBe(true);
    expect(momentReached({ kind: 'tick', value: 120 }, sim)).toBe(true);
    expect(momentReached({ kind: 'tick', value: 121 }, sim)).toBe(false);
    expect(momentReached({ kind: 'ping', value: 2 }, sim)).toBe(true);
    expect(momentReached({ kind: 'ping', value: 3 }, sim)).toBe(false);
    expect(momentReached({ kind: 'status', value: 'caught' }, sim)).toBe(false);
    expect(momentReached({ kind: 'throw', value: 1 }, sim)).toBe(true);
    expect(momentReached({ kind: 'throw', value: 2 }, sim)).toBe(false);
  });

  it('the "caught" capture route really gets caught (the screenshot depends on it)', () => {
    const level = LEVELS[CAUGHT_LEVEL];
    if (!level) throw new Error('no level');
    const result = runBotRoute(level, 'shot', CAUGHT_ROUTE);
    expect(result.outcome).toBe('caught');
  });
});
