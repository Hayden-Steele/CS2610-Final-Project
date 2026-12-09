/** Color helpers for the color filter and color-matching nodes. */

export const COLOR_FAMILIES = [
  'black', 'white', 'gray', 'beige', 'brown', 'navy',
  'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink',
] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number];

/** Families that go with anything. */
const NEUTRALS = new Set<ColorFamily>(['black', 'white', 'gray', 'beige', 'brown', 'navy']);

interface Hsl { h: number; s: number; l: number }

export function hexToHsl(hex: string): Hsl {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return { h: 0, s: 0, l: 0.5 };
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x!, 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

export function colorFamily(hex: string): ColorFamily {
  const { h, s, l } = hexToHsl(hex);
  if (l < 0.12) return 'black';
  if (l > 0.92) return 'white';
  if (s < 0.12) return l < 0.3 ? 'black' : l > 0.85 ? 'white' : 'gray';
  if (h >= 20 && h < 50 && l > 0.65 && s < 0.6) return 'beige';
  if (h >= 10 && h < 45 && l < 0.4) return 'brown';
  if (h >= 200 && h < 250 && l < 0.3) return 'navy';
  if (h < 12 || h >= 345) return 'red';
  if (h < 40) return 'orange';
  if (h < 68) return 'yellow';
  if (h < 165) return 'green';
  if (h < 255) return 'blue';
  if (h < 290) return 'purple';
  return 'pink';
}

export function isNeutral(hex: string): boolean {
  return NEUTRALS.has(colorFamily(hex));
}

/**
 * Simple color-wheel matching: neutrals go with everything; otherwise colors match
 * when they are close on the wheel (analogous) or roughly opposite (complementary).
 */
export function colorsMatch(a: string, b: string): boolean {
  if (isNeutral(a) || isNeutral(b)) return true;
  const ha = hexToHsl(a).h;
  const hb = hexToHsl(b).h;
  let diff = Math.abs(ha - hb);
  if (diff > 180) diff = 360 - diff;
  return diff <= 40 || diff >= 150;
}
