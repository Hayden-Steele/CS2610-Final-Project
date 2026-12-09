import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../lib/rng.js';
import { planDay } from '../services/planner.js';
import { evaluateGraph } from './evaluate.js';
import { edge, graph, item, node } from './testUtils.js';
import { validateGraph } from './validate.js';

const WORK = 7; // clothing tag id
const WORK_DAY = 3; // day tag id

const polo = item({ id: 1, type: 'shirt', tagIds: [WORK] });
const tee = item({ id: 2, type: 'shirt' });
const jeans = item({ id: 3, type: 'pants' });

// "On work days, wear a shirt tagged work"
const workRule = graph(
  [
    node('day', 'dayHasTag', { tag: WORK_DAY }),
    node('s', 'clothingSearch', { itemType: 'shirt' }),
    node('f', 'filterTag', { mode: 'has', tag: WORK }),
    node('p', 'pickRandom'),
    node('w', 'wearThis'),
  ],
  [edge('s', 'items', 'f', 'items'), edge('f', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item'), edge('day', 'result', 'w', 'when')],
);

describe('tag nodes', () => {
  const ctx = (dayTagIds: number[]) => ({ date: '2026-12-09', weather: null, items: [polo, tee, jeans], dayTagIds, rng: mulberry32(1) });

  it('fires only on days with the day tag, and filters by clothing tag', () => {
    expect(evaluateGraph(workRule, ctx([WORK_DAY])).map((p) => p.item.id)).toEqual([polo.id]);
    expect(evaluateGraph(workRule, ctx([]))).toEqual([]);
  });

  it("'doesn't have tag' keeps untagged items", () => {
    const g = graph(
      [node('s', 'clothingSearch', { itemType: 'shirt' }), node('f', 'filterTag', { mode: 'hasNot', tag: WORK }), node('p', 'pickRandom'), node('w', 'wearThis')],
      [edge('s', 'items', 'f', 'items'), edge('f', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g, ctx([])).map((p) => p.item.id)).toEqual([tee.id]);
  });

  it('planDay passes day tags through to rules', () => {
    const plan = planDay({ date: '2026-12-09', weather: null, items: [polo, tee, jeans], rules: [{ id: 1, name: 'Work', graph: workRule }], dayTagIds: [WORK_DAY], rng: mulberry32(1) });
    expect(plan.slots[0]).toMatchObject({ slot: 'shirt', item: { id: polo.id }, reason: 'Rule: Work' });
  });

  it('validation requires tag fields to name one of the user’s tags', () => {
    expect(validateGraph(workRule, { itemTags: new Set([WORK]), dayTags: new Set([WORK_DAY]) })).toEqual([]);
    const errors = validateGraph(workRule, { itemTags: new Set(), dayTags: new Set() }).join('\n');
    expect(errors).toMatch(/choose a clothing tag/);
    expect(errors).toMatch(/choose a day tag/);
    const unset = graph([node('day', 'dayHasTag'), ...workRule.nodes.slice(1)], workRule.edges);
    expect(validateGraph(unset).join()).toMatch(/choose a day tag/);
  });
});
