/** Small seeded PRNG so predictions are stable between page loads. */

export type Rng = () => number;

export function hashString(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededRng(...parts: Array<string | number>): Rng {
  return mulberry32(hashString(parts.join('|')));
}

export function pickRandom<T>(list: readonly T[], rng: Rng): T | null {
  if (list.length === 0) return null;
  return list[Math.floor(rng() * list.length)] ?? null;
}
