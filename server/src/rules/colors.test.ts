import { describe, expect, it } from 'vitest';
import { colorFamily, colorsMatch } from './colors.js';

describe('colors', () => {
  it('classifies common colors', () => {
    expect(colorFamily('#000000')).toBe('black');
    expect(colorFamily('#ffffff')).toBe('white');
    expect(colorFamily('#808080')).toBe('gray');
    expect(colorFamily('#ff0000')).toBe('red');
    expect(colorFamily('#1565c0')).toBe('blue');
    expect(colorFamily('#1a237e')).toBe('navy');
    expect(colorFamily('#5d4037')).toBe('brown');
    expect(colorFamily('#2e7d32')).toBe('green');
    expect(colorFamily('#ffeb3b')).toBe('yellow');
  });

  it('neutrals match anything; clashing hues do not', () => {
    expect(colorsMatch('#808080', '#ff0000')).toBe(true);
    expect(colorsMatch('#1565c0', '#ff9800')).toBe(true); // complementary
    expect(colorsMatch('#ff0000', '#2e7d32')).toBe(false);
  });
});

describe('color distance (CIEDE2000)', () => {
  it('matches the Sharma et al. reference data', async () => {
    const { deltaE2000 } = await import('./colors.js');
    // Pairs and expected ΔE00 from Sharma, Wu & Dalal (2005), Table 1.
    const cases: Array<[[number, number, number], [number, number, number], number]> = [
      [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
      [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
      [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
      [[50, 0, 0], [50, -1, 2], 2.3669],
      [[50, 2.5, 0], [73, 25, -18], 27.1492],
      [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
      [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
      [[90.9257, -0.5406, -0.9208], [88.6381, -0.8985, -0.7239], 1.5381],
    ];
    for (const [[L1, a1, b1], [L2, a2, b2], expected] of cases) {
      expect(deltaE2000({ L: L1, a: a1, b: b1 }, { L: L2, a: a2, b: b2 })).toBeCloseTo(expected, 4);
    }
  });

  it('hex colors: identical is 0, black/white is ~100, near shades are small', async () => {
    const { colorDistance, hexToLab } = await import('./colors.js');
    expect(colorDistance('#336699', '#336699')).toBe(0);
    expect(colorDistance('#000000', '#ffffff')).toBeCloseTo(100, 0);
    expect(colorDistance('#1565c0', '#1a6ac4')).toBeLessThan(3);
    expect(colorDistance('#1565c0', '#ff9800')).toBeGreaterThan(50);
    expect(hexToLab('#ffffff').L).toBeCloseTo(100, 3);
  });
});
