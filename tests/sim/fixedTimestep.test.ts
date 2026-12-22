import { describe, expect, it } from 'vitest';
import { FixedTimestep, MAX_FRAME_MS, TICK_MS, TICK_RATE } from '../../src/sim/fixedTimestep';

function runFrames(loop: FixedTimestep, frameMs: number, frames: number): number {
  let ticks = 0;
  for (let i = 0; i < frames; i++) ticks += loop.advance(frameMs, () => undefined);
  return ticks;
}

describe('FixedTimestep', () => {
  it('runs 60 ticks per simulated second at 60 Hz', () => {
    expect(runFrames(new FixedTimestep(), 1000 / 60, 60)).toBe(TICK_RATE);
  });

  it('runs the same 60 ticks per second at 120 Hz', () => {
    expect(runFrames(new FixedTimestep(), 1000 / 120, 120)).toBe(TICK_RATE);
  });

  it('runs the same number of ticks with jittery frames', () => {
    const loop = new FixedTimestep();
    const frames = [7, 9, 8.5, 25, 3, 16.6, 16.7, 14.2]; // sums to 100 ms
    let ticks = 0;
    for (let rep = 0; rep < 10; rep++) for (const f of frames) ticks += loop.advance(f, () => {});
    expect(ticks).toBe(Math.floor(1000 / TICK_MS + 1e-6));
  });

  it('passes consecutive tick numbers to the step function', () => {
    const loop = new FixedTimestep();
    const seen: number[] = [];
    loop.advance(TICK_MS * 3, (t) => seen.push(t));
    loop.advance(TICK_MS * 2, (t) => seen.push(t));
    expect(seen).toEqual([0, 1, 2, 3, 4]);
    expect(loop.tick).toBe(5);
  });

  it('clamps long frames and caps ticks per frame', () => {
    const loop = new FixedTimestep({ maxTicksPerFrame: 5 });
    expect(loop.advance(10_000, () => {})).toBe(5);
    expect(loop.alpha).toBeLessThan(1);
    const unclamped = new FixedTimestep({ maxTicksPerFrame: 1000 });
    expect(unclamped.advance(10_000, () => {})).toBe(Math.round(MAX_FRAME_MS / TICK_MS)); // 15
  });

  it('ignores zero, negative and non-finite frame times', () => {
    const loop = new FixedTimestep();
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(loop.advance(bad, () => {})).toBe(0);
    }
    expect(loop.tick).toBe(0);
  });

  it('exposes an interpolation alpha in [0, 1)', () => {
    const loop = new FixedTimestep();
    loop.advance(TICK_MS * 0.5, () => {});
    expect(loop.alpha).toBeCloseTo(0.5, 5);
    loop.advance(TICK_MS * 0.75, () => {});
    expect(loop.alpha).toBeCloseTo(0.25, 5);
  });

  it('resets', () => {
    const loop = new FixedTimestep();
    loop.advance(100, () => {});
    loop.reset();
    expect(loop.tick).toBe(0);
    expect(loop.alpha).toBe(0);
  });
});
