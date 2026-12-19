// Seeded randomness. Games must never call Math.random(): undo and resume
// rebuild the game by replaying events, so every random pick has to come
// from config.options.seed plus something stable (round, turn, …).

/**
 * Deterministic PRNG for a seed and any number of integer keys.
 * @param {number} seed
 * @param {...number} keys
 * @returns {() => number} uniform floats in [0, 1)
 */
export function rng(seed, ...keys) {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  for (const k of keys) {
    h = Math.imul(h ^ (k >>> 0), 0x85ebca6b);
    h = (h ^ (h >>> 13)) >>> 0;
  }
  let a = h >>> 0;
  return () => {
    // mulberry32
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {() => number} next @param {number} min @param {number} max inclusive */
export function randInt(next, min, max) {
  return min + Math.floor(next() * (max - min + 1));
}

/** A fresh seed for a new game (the only place wall-clock randomness enters). */
export function newSeed() {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}
