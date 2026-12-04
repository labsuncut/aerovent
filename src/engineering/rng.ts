/**
 * Small deterministic pseudo-random generator (mulberry32).
 * State is a single 32-bit integer carried in the simulation state, so identical
 * seeds and inputs always reproduce identical sensor noise.
 */
export function nextRandom(seed: number): { value: number; seed: number } {
  const next = (seed + 0x6d2b79f5) | 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, seed: next };
}

/** Approximately standard-normal sample (sum of three uniforms, bounded to ±3). */
export function nextNoise(seed: number): { value: number; seed: number } {
  const a = nextRandom(seed);
  const b = nextRandom(a.seed);
  const c = nextRandom(b.seed);
  return { value: (a.value + b.value + c.value - 1.5) * 2, seed: c.seed };
}
