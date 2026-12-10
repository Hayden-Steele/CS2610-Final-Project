import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../lib/rng.js';
import { planDay } from '../services/planner.js';
import { evaluateGraph } from './evaluate.js';
import { edge, graph, item, node } from './testUtils.js';
import { validateGraph } from './validate.js';

// One tag system: "Work" labels work clothes and is also scheduled on work days.
const WORK = 7;
const GYM = 8;

const polo = item({ id: 1, type: 'shirt', tagIds: [WORK] });
const tee = item({ id: 2, type: 'shirt' });
const gymTee = item({ id: 3, type: 'shirt', tagIds: [GYM] });
const both = item({ id: 4, type: 'shirt', tagIds: [WORK, GYM] });
const jeans = item({ id: 5, type: 'pants' });
const items = [polo, tee, gymTee, both, jeans];

const ctx = (dayTagIds: number[]) => ({ date: '2026-12-09', weather: null, items, dayTagIds, rng: mulberry32(1) });

/** Ids of the shirts a Filter by Tags node keeps (read back one at a time with Pick Index). */
function kept(mode: string, opts: { wireDayTags?: boolean; tag?: number }, dayTagIds: number[]): number[] {
  const ids: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const nodes = [
      node('s', 'clothingSearch', { itemType: 'shirt' }),
      node('f', 'filterTag', { mode, ...(opts.tag ? { tag: opts.tag } : {}) }),
      node('p', 'pickIndex', { index: i }),
      node('w', 'wearThis'),
    ];
    const edges = [edge('s', 'items', 'f', 'items'), edge('f', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')];
    if (opts.wireDayTags) {
      nodes.push(node('d', 'dayTags'));
      edges.push(edge('d', 'tags', 'f', 'tags'));
    }
    const pick = evaluateGraph(graph(nodes, edges), ctx(dayTagIds))[0];
    if (pick) ids.push(pick.item.id);
  }
  return ids;
}

describe('tag nodes', () => {
  it('Day Tags -> Filter by Tags matches clothes to the day', () => {
    const g = graph(
      [
        node('d', 'dayTags'),
        node('s', 'clothingSearch', { itemType: 'shirt' }),
        node('f', 'filterTag', { mode: 'has' }),
        node('sort', 'sort', { property: 'warmth', direction: 'asc' }),
        node('p', 'pickIndex', { index: 0 }),
        node('w', 'wearThis'),
      ],
      [edge('d', 'tags', 'f', 'tags'), edge('s', 'items', 'f', 'items'), edge('f', 'items', 'sort', 'items'), edge('sort', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g, ctx([WORK])).map((p) => p.item.id)).toEqual([polo.id]);
    expect(evaluateGraph(g, ctx([GYM])).map((p) => p.item.id)).toEqual([gymTee.id]);
    expect(evaluateGraph(g, ctx([]))).toEqual([]);
  });

  it('Filter by Tags modes: any / all / none, with the tag field or a wired list', () => {
    expect(kept('has', { tag: WORK }, [])).toEqual([polo.id, both.id]);
    expect(kept('hasNot', { tag: WORK }, [])).toEqual([tee.id, gymTee.id]);
    expect(kept('has', { wireDayTags: true }, [WORK, GYM])).toEqual([polo.id, gymTee.id, both.id]);
    expect(kept('hasAll', { wireDayTags: true }, [WORK, GYM])).toEqual([both.id]);
  });

  it('Has Tag, Tag and Item Tags', () => {
    // Wear a work-tagged shirt only if the day has the Work tag (Day Tags -> Has Tag).
    const g = graph(
      [
        node('d', 'dayTags'),
        node('h', 'hasTag', { tag: WORK }),
        node('s', 'clothingSearch', { itemType: 'shirt' }),
        node('t', 'tag', { tag: WORK }),
        node('f', 'filterTag', { mode: 'has' }),
        node('p', 'pickIndex', { index: 0 }),
        node('w', 'wearThis'),
      ],
      [edge('d', 'tags', 'h', 'tags'), edge('h', 'result', 'w', 'when'), edge('t', 'tags', 'f', 'tags'), edge('s', 'items', 'f', 'items'), edge('f', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g, ctx([WORK])).map((p) => p.item.id)).toEqual([polo.id]);
    expect(evaluateGraph(g, ctx([GYM]))).toEqual([]);

    // Item Tags -> Has Tag: wear the first shirt only if it is a gym shirt.
    const g2 = graph(
      [node('s', 'clothingSearch', { itemType: 'shirt' }), node('p', 'pickIndex', { index: 2 }), node('it', 'itemTags'), node('h', 'hasTag', { tag: GYM }), node('w', 'wearThis')],
      [edge('s', 'items', 'p', 'items'), edge('p', 'item', 'it', 'item'), edge('it', 'tags', 'h', 'tags'), edge('h', 'result', 'w', 'when'), edge('p', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g2, ctx([])).map((p) => p.item.id)).toEqual([gymTee.id]);
  });

  it('Day Has Tag shortcut and planDay pass day tags through', () => {
    const rule = graph(
      [node('day', 'dayHasTag', { tag: WORK }), node('s', 'clothingSearch', { itemType: 'shirt' }), node('f', 'filterTag', { mode: 'has', tag: WORK }), node('p', 'pickIndex', { index: 0 }), node('w', 'wearThis')],
      [edge('s', 'items', 'f', 'items'), edge('f', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item'), edge('day', 'result', 'w', 'when')],
    );
    const plan = planDay({ date: '2026-12-09', weather: null, items, rules: [{ id: 1, name: 'Work', graph: rule }], dayTagIds: [WORK], rng: mulberry32(1) });
    expect(plan.slots[0]).toMatchObject({ slot: 'shirt', item: { id: polo.id }, reason: 'Rule: Work' });
  });

  it('validation: tag fields must name one of your tags, unless the socket is wired', () => {
    const tags = { tagIds: new Set([WORK]) };
    const base = (data: Record<string, unknown>, wire: boolean) =>
      graph(
        [node('s', 'clothingSearch'), node('f', 'filterTag', data), node('p', 'pickRandom'), node('w', 'wearThis'), ...(wire ? [node('d', 'dayTags')] : [])],
        [edge('s', 'items', 'f', 'items'), edge('f', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item'), ...(wire ? [edge('d', 'tags', 'f', 'tags')] : [])],
      );
    expect(validateGraph(base({ tag: WORK }, false), tags)).toEqual([]);
    expect(validateGraph(base({ tag: 999 }, false), tags).join()).toMatch(/choose a tag/);
    expect(validateGraph(base({}, false), tags).join()).toMatch(/choose a tag/);
    expect(validateGraph(base({}, true), tags)).toEqual([]);
    // tags sockets only connect to tags sockets
    const bad = graph([node('d', 'dayTags'), node('w', 'wearThis')], [edge('d', 'tags', 'w', 'item')]);
    expect(validateGraph(bad).join()).toMatch(/Can't connect/);
  });
});
