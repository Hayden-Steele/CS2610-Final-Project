import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../lib/rng.js';
import { STARTER_RULES } from '../rules/starters.js';
import { item } from '../rules/testUtils.js';
import type { DayWeather } from '../rules/types.js';
import { planDay, predictDays } from './planner.js';

const cold: DayWeather = { date: '2026-12-09', high: 35, low: 20, precipChance: 0, summary: 'Cold' };
const rainy: DayWeather = { date: '2026-12-09', high: 60, low: 45, precipChance: 80, summary: 'Rain' };
const [coldRule, rainRule] = STARTER_RULES.map((r, i) => ({ id: i + 1, name: r.name, graph: r.graph })) as [
  { id: number; name: string; graph: (typeof STARTER_RULES)[0]['graph'] },
  { id: number; name: string; graph: (typeof STARTER_RULES)[0]['graph'] },
];

describe('planDay', () => {
  const tee = item({ id: 1, type: 'shirt', warmth: 1 });
  const sweater = item({ id: 2, type: 'shirt', warmth: 5 });
  const jeans = item({ id: 3, type: 'pants' });
  const jacket = item({ id: 4, type: 'jacket' });

  it('rules fill slots; shirt and pants are filled randomly otherwise', () => {
    const plan = planDay({ date: cold.date, weather: cold, items: [tee, sweater, jeans, jacket], rules: [coldRule], rng: mulberry32(1) });
    expect(plan.slots.map((s) => [s.slot, s.item.id, s.reason])).toEqual([
      ['shirt', sweater.id, `Rule: ${coldRule.name}`],
      ['pants', jeans.id, 'Random clean item'],
    ]);
  });

  it('jackets only come from rules', () => {
    const dry = planDay({ date: cold.date, weather: cold, items: [tee, jeans, jacket], rules: [rainRule], rng: mulberry32(1) });
    expect(dry.slots.find((s) => s.slot === 'jacket')).toBeUndefined();
    const wet = planDay({ date: rainy.date, weather: rainy, items: [tee, jeans, jacket], rules: [rainRule], rng: mulberry32(1) });
    expect(wet.slots.find((s) => s.slot === 'jacket')?.item.id).toBe(jacket.id);
  });

  it('first rule to fill a slot wins', () => {
    const coolShirt = { ...coldRule, id: 9, name: 'Coolest shirt', graph: {
      nodes: [
        { id: 's', type: 'clothingSearch', position: { x: 0, y: 0 }, data: { itemType: 'shirt' } },
        { id: 'sort', type: 'sort', position: { x: 0, y: 0 }, data: { property: 'warmth', direction: 'asc' } },
        { id: 'p', type: 'pickIndex', position: { x: 0, y: 0 }, data: { index: 0 } },
        { id: 'w', type: 'wearThis', position: { x: 0, y: 0 }, data: {} },
      ],
      edges: [
        { id: '1', source: 's', sourceHandle: 'items', target: 'sort', targetHandle: 'items' },
        { id: '2', source: 'sort', sourceHandle: 'items', target: 'p', targetHandle: 'items' },
        { id: '3', source: 'p', sourceHandle: 'item', target: 'w', targetHandle: 'item' },
      ],
    } };
    const a = planDay({ date: cold.date, weather: cold, items: [tee, sweater, jeans], rules: [coolShirt, coldRule], rng: mulberry32(1) });
    expect(a.slots[0]!.item.id).toBe(tee.id);
    const b = planDay({ date: cold.date, weather: cold, items: [tee, sweater, jeans], rules: [coldRule, coolShirt], rng: mulberry32(1) });
    expect(b.slots[0]!.item.id).toBe(sweater.id);
  });

  it('skips dirty items and warns when a required slot is empty', () => {
    const dirtyJeans = { ...jeans, wearCount: jeans.wearLimit };
    const plan = planDay({ date: cold.date, weather: null, items: [tee, dirtyJeans], rules: [], rng: mulberry32(1) });
    expect(plan.slots.map((s) => s.item.id)).toEqual([tee.id]);
    expect(plan.warnings.join()).toMatch(/No clean pants/);
  });

  it('a failing rule becomes a warning, not a crash', () => {
    const broken = { id: 7, name: 'Broken', graph: { nodes: [{ id: 'x', type: 'teleport', position: { x: 0, y: 0 }, data: {} }, { id: 'w', type: 'wearThis', position: { x: 0, y: 0 }, data: {} }], edges: [{ id: 'e', source: 'x', sourceHandle: 'o', target: 'w', targetHandle: 'item' }] } };
    const plan = planDay({ date: cold.date, weather: null, items: [tee, jeans], rules: [broken], rng: mulberry32(1) });
    expect(plan.warnings.join()).toMatch(/Broken/);
    expect(plan.slots).toHaveLength(2);
  });
});

describe('predictDays', () => {
  const days = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'].map((date) => ({ date, weather: null }));

  it('simulates wear without washing, so items run out', () => {
    const shirt = item({ id: 10, type: 'shirt', wearLimit: 2 });
    const pants = item({ id: 11, type: 'pants', wearLimit: 3 });
    const { plans, dueDates } = predictDays({ userId: 1, days, items: [shirt, pants], rules: [] });
    expect(plans.map((p) => p.slots.length)).toEqual([2, 2, 1, 0]);
    expect(plans[2]!.warnings.join()).toMatch(/No clean shirts/);
    expect(dueDates.get(shirt.id)).toBe('2026-12-10');
    expect(dueDates.get(pants.id)).toBe('2026-12-11');
  });

  it('is deterministic for the same user and dates', () => {
    const many = Array.from({ length: 6 }, (_, i) => item({ id: 20 + i, type: i % 2 ? 'shirt' : 'pants', wearLimit: 5 }));
    const a = predictDays({ userId: 1, days, items: many, rules: [] }).plans.map((p) => p.slots.map((s) => s.item.id));
    const b = predictDays({ userId: 1, days, items: many, rules: [] }).plans.map((p) => p.slots.map((s) => s.item.id));
    expect(a).toEqual(b);
  });

  it("uses today's saved outfit and does not double count a worn one", () => {
    const shirt = item({ id: 30, type: 'shirt', wearLimit: 2, wearCount: 1 }); // already worn today
    const other = item({ id: 31, type: 'shirt', wearLimit: 2 });
    const pants = item({ id: 32, type: 'pants', wearLimit: 10 });
    const fixed = new Map([[days[0]!.date, { itemIds: [shirt.id, pants.id], alreadyCounted: true }]]);
    const { plans } = predictDays({ userId: 1, days: days.slice(0, 2), items: [shirt, other, pants], rules: [], fixed });
    expect(plans[0]!.slots.map((s) => s.item.id)).toEqual([shirt.id, pants.id]);
    // shirt still has one wear left, so it's still available tomorrow
    expect(plans[1]!.slots.length).toBe(2);
  });
});

describe('hoodies', () => {
  const tee = item({ id: 40, type: 'shirt' });
  const hoodie = item({ id: 41, type: 'hoodie', warmth: 4 });
  const jeans = item({ id: 42, type: 'pants' });

  it('are their own slot, filled only by rules', () => {
    const none = planDay({ date: '2026-12-09', weather: null, items: [tee, hoodie, jeans], rules: [], rng: mulberry32(1) });
    expect(none.slots.map((s) => s.slot)).toEqual(['shirt', 'pants']);

    const hoodieRule = {
      id: 1,
      name: 'Hoodie',
      graph: {
        nodes: [
          { id: 's', type: 'clothingSearch', position: { x: 0, y: 0 }, data: { itemType: 'hoodie' } },
          { id: 'p', type: 'pickRandom', position: { x: 0, y: 0 }, data: {} },
          { id: 'w', type: 'wearThis', position: { x: 0, y: 0 }, data: {} },
        ],
        edges: [
          { id: '1', source: 's', sourceHandle: 'items', target: 'p', targetHandle: 'items' },
          { id: '2', source: 'p', sourceHandle: 'item', target: 'w', targetHandle: 'item' },
        ],
      },
    };
    const plan = planDay({ date: '2026-12-09', weather: null, items: [tee, hoodie, jeans], rules: [hoodieRule], rng: mulberry32(1) });
    expect(plan.slots.map((s) => [s.slot, s.item.id])).toEqual([['shirt', tee.id], ['hoodie', hoodie.id], ['pants', jeans.id]]);
  });
});
