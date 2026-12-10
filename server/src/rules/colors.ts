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

// ---------- color math (sRGB -> CIELAB, CIEDE2000) ----------

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export interface Lab {
  L: number;
  a: number;
  b: number;
}

/** sRGB hex -> CIELAB (D65 white point). */
export function hexToLab(hex: string): Lab {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  const [r, g, b] = (m ? [m[1], m[2], m[3]] : ['80', '80', '80']).map((x) => {
    const c = parseInt(x!, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; // undo sRGB gamma
  }) as [number, number, number];
  // linear RGB -> XYZ, normalized by the D65 reference white
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const [fx, fy, fz] = [f(X), f(Y), f(Z)];
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/**
 * CIEDE2000 color difference: how different two colors look to a person.
 * About 1 = barely noticeable, 2–10 = noticeable, 50+ = very different (max ≈ 100+).
 * Follows Sharma, Wu & Dalal (2005).
 */
export function deltaE2000(x: Lab, y: Lab): number {
  const avgC = (Math.hypot(x.a, x.b) + Math.hypot(y.a, y.b)) / 2;
  const G = 0.5 * (1 - Math.sqrt(avgC ** 7 / (avgC ** 7 + 25 ** 7)));
  const a1 = (1 + G) * x.a;
  const a2 = (1 + G) * y.a;
  const C1 = Math.hypot(a1, x.b);
  const C2 = Math.hypot(a2, y.b);
  const h = (b: number, a: number) => (b === 0 && a === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360);
  const h1 = h(x.b, a1);
  const h2 = h(y.b, a2);

  const dL = y.L - x.L;
  const dC = C2 - C1;
  let dh = 0;
  if (C1 * C2 !== 0) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin(rad(dh / 2));

  const Lm = (x.L + y.L) / 2;
  const Cm = (C1 + C2) / 2;
  let hm = h1 + h2;
  if (C1 * C2 !== 0) {
    if (Math.abs(h1 - h2) <= 180) hm = (h1 + h2) / 2;
    else hm = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  }
  const T = 1 - 0.17 * Math.cos(rad(hm - 30)) + 0.24 * Math.cos(rad(2 * hm)) + 0.32 * Math.cos(rad(3 * hm + 6)) - 0.2 * Math.cos(rad(4 * hm - 63));
  const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2);
  const SC = 1 + 0.045 * Cm;
  const SH = 1 + 0.015 * Cm * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

export function colorDistance(a: string, b: string): number {
  return deltaE2000(hexToLab(a), hexToLab(b));
}
