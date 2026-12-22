/**
 * Deterministic, seedable pseudo-random number generator for the simulation.
 *
 * Algorithm: sfc32 (Small Fast Counting, 128-bit state), seeded by hashing the seed with cyrb128.
 * Everything in `src/sim` that needs randomness must take an `Rng`; `Math.random()` is banned
 * there by lint so that levels, creature AI, bot routes and the Daily Dive are reproducible.
 *
 * Changing this algorithm changes every procedurally generated level and every recorded replay:
 * the golden-value test in tests/sim/rng.test.ts guards against doing that by accident.
 */

export type Seed = number | string;

/** Serialisable RNG state, e.g. for checkpoints or replays. */
export type RngState = readonly [number, number, number, number];

/** cyrb128: hashes a string into four 32-bit unsigned integers. */
export function hashSeed(seed: Seed): [number, number, number, number] {
  const str = String(seed);
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

const UINT32_RANGE = 4294967296; // 2^32

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: Seed) {
    [this.a, this.b, this.c, this.d] = hashSeed(seed);
    // Warm up so that similar seeds diverge quickly.
    for (let i = 0; i < 12; i++) this.nextUint32();
  }

  /** Restores a generator from a state captured with {@link getState}. */
  static fromState(state: RngState): Rng {
    const rng = Object.create(Rng.prototype) as Rng;
    [rng.a, rng.b, rng.c, rng.d] = state.map((v) => v >>> 0) as [number, number, number, number];
    return rng;
  }

  getState(): RngState {
    return [this.a >>> 0, this.b >>> 0, this.c >>> 0, this.d >>> 0];
  }

  /** Next 32-bit unsigned integer. */
  nextUint32(): number {
    let t = (this.a + this.b) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.d = (this.d + 1) | 0;
    t = (t + this.d) | 0;
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Float in [0, 1). */
  next(): number {
    return this.nextUint32() / UINT32_RANGE;
  }

  /** Float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Integer in [minInclusive, maxExclusive). */
  int(minInclusive: number, maxExclusive: number): number {
    if (!Number.isInteger(minInclusive) || !Number.isInteger(maxExclusive)) {
      throw new RangeError('Rng.int bounds must be integers');
    }
    if (maxExclusive <= minInclusive) {
      throw new RangeError('Rng.int requires maxExclusive > minInclusive');
    }
    return minInclusive + Math.floor(this.next() * (maxExclusive - minInclusive));
  }

  /** True with probability `p` (0..1). */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** A random element of a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('Rng.pick on an empty array');
    return items[this.int(0, items.length)] as T;
  }

  /** Shuffles `items` in place (Fisher–Yates) and returns it. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i + 1);
      const tmp = items[i] as T;
      items[i] = items[j] as T;
      items[j] = tmp;
    }
    return items;
  }

  /**
   * A new, independent generator derived from this one and a label, e.g. one per creature.
   * Advances this generator by one step, so call order matters (deterministically).
   */
  fork(label: string): Rng {
    return new Rng(`${this.nextUint32()}:${label}`);
  }
}
