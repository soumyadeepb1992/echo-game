/**
 * Fixed-timestep driver: the simulation always advances in whole ticks of TICK_MS,
 * independent of the display refresh rate (60 Hz, 120 Hz, or a stuttering frame).
 * Rendering interpolates between ticks using {@link FixedTimestep.alpha}.
 */

export const TICK_RATE = 60;
export const TICK_MS = 1000 / TICK_RATE;

/** Frames longer than this (e.g. after the app was backgrounded) are clamped. */
export const MAX_FRAME_MS = 250;

/** Small tolerance so that 60 frames of 16.666… ms reliably yield 60 ticks. */
const EPSILON = 1e-6;

export interface FixedTimestepOptions {
  tickMs?: number;
  maxFrameMs?: number;
  /** Upper bound on ticks per frame, so a slow device cannot spiral. */
  maxTicksPerFrame?: number;
}

export class FixedTimestep {
  readonly tickMs: number;
  private readonly maxFrameMs: number;
  private readonly maxTicksPerFrame: number;
  private accumulator = 0;
  private tickCount = 0;

  constructor(options: FixedTimestepOptions = {}) {
    this.tickMs = options.tickMs ?? TICK_MS;
    this.maxFrameMs = options.maxFrameMs ?? MAX_FRAME_MS;
    this.maxTicksPerFrame = options.maxTicksPerFrame ?? 8;
    if (!(this.tickMs > 0)) throw new RangeError('tickMs must be > 0');
  }

  /** Total ticks run since construction or the last reset. */
  get tick(): number {
    return this.tickCount;
  }

  /** Progress towards the next tick, in [0, 1). Use it to interpolate rendering. */
  get alpha(): number {
    return Math.min(this.accumulator / this.tickMs, 1 - Number.EPSILON);
  }

  /**
   * Adds a frame's elapsed time and runs `step` once per whole tick that is due.
   * Returns the number of ticks run.
   */
  advance(frameMs: number, step: (tick: number) => void): number {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return 0;
    this.accumulator += Math.min(frameMs, this.maxFrameMs);

    let ran = 0;
    while (this.accumulator + EPSILON >= this.tickMs && ran < this.maxTicksPerFrame) {
      step(this.tickCount);
      this.tickCount++;
      this.accumulator -= this.tickMs;
      ran++;
    }
    if (this.accumulator < 0) this.accumulator = 0;
    // If we hit the cap, drop the backlog rather than trying to catch up forever.
    if (ran === this.maxTicksPerFrame && this.accumulator >= this.tickMs) {
      this.accumulator = 0;
    }
    return ran;
  }

  reset(): void {
    this.accumulator = 0;
    this.tickCount = 0;
  }
}
