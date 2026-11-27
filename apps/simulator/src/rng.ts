/**
 * Deterministic seeded PRNG (Mulberry32) and Gaussian noise helper.
 *
 * Build plan principle 4: same seed produces byte-identical simulation runs.
 * Matches the Mulberry32 generator used in twin-core ADR-7/ADR-9 sweeps.
 */

export interface RngState {
  state: number;
}

export interface SeededRng {
  /** Uniform float in `[0, 1)`. */
  next(): number;
  /** Standard normal `N(0, 1)` via Box-Muller transform. */
  nextNormal(): number;
  /** Returns true with probability `p` in `[0, 1]`. */
  chance(p: number): boolean;
  /** Uniform float in `[min, max)`. */
  range(min: number, max: number): number;
  /** JSON-safe internal state for deterministic snapshots. */
  snapshot(): RngState;
}

/** Normalizes any integer seed into an unsigned 32-bit integer. */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed) || !Number.isInteger(seed)) {
    throw new RangeError(`Simulator seed must be a finite integer, got ${seed}`);
  }
  return seed >>> 0;
}

/** Creates a deterministic seeded PRNG from an integer `seed` or restored state. */
export function createSeededRng(seed: number): SeededRng {
  let a = normalizeSeed(seed);

  const next = (): number => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const nextNormal = (): number => {
    const u1 = Math.max(1e-12, next());
    const u2 = next();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  const chance = (p: number): boolean => {
    if (p <= 0) return false;
    if (p >= 1) return true;
    return next() < p;
  };

  const range = (min: number, max: number): number => min + (max - min) * next();

  const snapshot = (): RngState => ({ state: a >>> 0 });

  return { next, nextNormal, chance, range, snapshot };
}
