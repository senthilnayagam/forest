// Small deterministic PRNG (mulberry32) plus helpers.
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    reset: (newSeed) => { a = (newSeed >>> 0) || 1; },
    range: (lo, hi) => lo + (hi - lo) * next(),
    signed: () => next() * 2 - 1,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p) => next() < p,
    // roughly gaussian, mean 0, sd ~1
    gauss: () => (next() + next() + next() + next() - 2) * 1.732,
  };
}

export function hashSeed(...parts) {
  let h = 2166136261;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return h >>> 0;
}
