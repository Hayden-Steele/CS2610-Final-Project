import type { EngineItem } from '../rules/types.js';

/** Pure laundry logic shared by the planner, predictions and API. */

export function isClean(item: Pick<EngineItem, 'wearCount' | 'wearLimit'>): boolean {
  return item.wearCount < item.wearLimit;
}

export function wearsLeft(item: Pick<EngineItem, 'wearCount' | 'wearLimit'>): number {
  return Math.max(0, item.wearLimit - item.wearCount);
}

export function applyWear<T extends EngineItem>(item: T): T {
  return { ...item, wearCount: item.wearCount + 1 };
}

export function applyWash<T extends EngineItem>(item: T): T {
  return { ...item, wearCount: 0 };
}
