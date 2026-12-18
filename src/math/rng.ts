// Seeded RNG (mulberry32). Pure: the state is a number you pass along.

export type RngState = number;

/** Returns [uniform in [0, 1), next state]. */
export function rngNext(state: RngState): [number, RngState] {
  const s = (state + 0x6d2b79f5) | 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}

/** Uniform in [lo, hi). */
export function rngRange(state: RngState, lo: number, hi: number): [number, RngState] {
  const [u, s] = rngNext(state);
  return [lo + (hi - lo) * u, s];
}

/** Standard normal via Box–Muller. */
export function rngGauss(state: RngState, std = 1): [number, RngState] {
  const [u1, s1] = rngNext(state);
  const [u2, s2] = rngNext(s1);
  return [std * Math.sqrt(-2 * Math.log(1 - u1)) * Math.cos(2 * Math.PI * u2), s2];
}
