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
