import { describe, expect, it } from 'vitest';
import { item } from '../rules/testUtils.js';
import { applyWash, applyWear, isClean, wearsLeft } from './laundry.js';

describe('laundry logic', () => {
  it('an item is clean until it reaches its wear limit', () => {
    let shirt = item({ type: 'shirt', wearLimit: 2 });
    expect(isClean(shirt)).toBe(true);
    shirt = applyWear(shirt);
    expect(isClean(shirt)).toBe(true);
    expect(wearsLeft(shirt)).toBe(1);
    shirt = applyWear(shirt);
    expect(isClean(shirt)).toBe(false);
    expect(wearsLeft(shirt)).toBe(0);
  });

  it('washing resets the wear count without mutating the original', () => {
    const dirty = item({ type: 'pants', wearLimit: 1, wearCount: 3 });
    const washed = applyWash(dirty);
    expect(washed.wearCount).toBe(0);
    expect(isClean(washed)).toBe(true);
    expect(dirty.wearCount).toBe(3);
    expect(wearsLeft(dirty)).toBe(0);
  });
});
