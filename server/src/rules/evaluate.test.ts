import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../lib/rng.js';
import { evaluateGraph } from './evaluate.js';
import { STARTER_RULES } from './starters.js';
import { edge, graph, item, node } from './testUtils.js';
import type { DayWeather } from './types.js';

const rng = mulberry32(42);
const weather = (low: number, high = low + 20, precipChance = 0): DayWeather => ({ date: '2026-12-09', low, high, precipChance, summary: '' });

const tee = item({ id: 1, type: 'shirt', warmth: 1, color: '#ff0000' });
const flannel = item({ id: 2, type: 'shirt', warmth: 4, color: '#2e7d32' });
const sweater = item({ id: 3, type: 'shirt', warmth: 5, color: '#1565c0' });
const jeans = item({ id: 4, type: 'pants', warmth: 3, color: '#1a237e' });
const rainJacket = item({ id: 5, type: 'jacket', warmth: 2, color: '#ffeb3b' });
const items = [tee, flannel, sweater, jeans, rainJacket];

const coldRule = STARTER_RULES[0]!.graph;

describe('evaluateGraph', () => {
  it('ignores notes', () => {
    const withNote = { ...coldRule, nodes: [...coldRule.nodes, node('n', 'note', { text: 'Only on cold days' })] };
    expect(evaluateGraph(withNote, { date: '2026-12-09', weather: weather(30), items, dayTagIds: [], rng: mulberry32(1) })).toEqual(
      evaluateGraph(coldRule, { date: '2026-12-09', weather: weather(30), items, dayTagIds: [], rng: mulberry32(1) }),
    );
  });

  it('proposal example: low below 40°F picks a shirt with warmth 4+', () => {
    const picks = evaluateGraph(coldRule, { date: '2026-12-09', weather: weather(30), items, dayTagIds: [], rng });
    expect(picks).toHaveLength(1);
    expect([flannel.id, sweater.id]).toContain(picks[0]!.item.id);
  });

  it('does not fire when the condition is false', () => {
    expect(evaluateGraph(coldRule, { date: '2026-12-09', weather: weather(55), items, dayTagIds: [], rng })).toEqual([]);
  });

  it('does not fire when weather is missing', () => {
    expect(evaluateGraph(coldRule, { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })).toEqual([]);
  });

  it('sort + pick index picks the warmest shirt', () => {
    const g = graph(
      [node('s', 'clothingSearch', { itemType: 'shirt' }), node('sort', 'sort', { property: 'warmth', direction: 'desc' }), node('pick', 'pickIndex', { index: 0 }), node('w', 'wearThis')],
      [edge('s', 'items', 'sort', 'items'), edge('sort', 'items', 'pick', 'items'), edge('pick', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g, { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })[0]!.item.id).toBe(sweater.id);
  });

  it('pick index -1 picks the last item, and a wired index overrides the field', () => {
    const base = [node('s', 'clothingSearch', { itemType: 'shirt' }), node('sort', 'sort', { property: 'warmth', direction: 'asc' }), node('pick', 'pickIndex', { index: -1 }), node('w', 'wearThis')];
    const edges = [edge('s', 'items', 'sort', 'items'), edge('sort', 'items', 'pick', 'items'), edge('pick', 'item', 'w', 'item')];
    expect(evaluateGraph(graph(base, edges), { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })[0]!.item.id).toBe(sweater.id);

    const wired = graph([...base, node('n', 'number', { value: 1 })], [...edges, edge('n', 'value', 'pick', 'index')]);
    expect(evaluateGraph(wired, { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })[0]!.item.id).toBe(flannel.id);
  });

  it('filter by color family', () => {
    const g = graph(
      [node('s', 'clothingSearch', { itemType: 'any' }), node('f', 'filterColor', { mode: 'is', color: 'yellow' }), node('p', 'pickRandom'), node('w', 'wearThis')],
      [edge('s', 'items', 'f', 'items'), edge('f', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g, { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })[0]!.item.id).toBe(rainJacket.id);
  });

  it('if/else chooses a branch and boolean logic works', () => {
    // Weekend? (2026-12-12 is a Saturday) -> warmest shirt, else coolest shirt
    const g = graph(
      [
        node('d', 'date'),
        node('not', 'not'),
        node('and', 'and'),
        node('s', 'clothingSearch', { itemType: 'shirt' }),
        node('sort', 'sort', { property: 'warmth', direction: 'asc' }),
        node('first', 'pickIndex', { index: 0 }),
        node('last', 'pickIndex', { index: -1 }),
        node('if', 'ifElse'),
        node('w', 'wearThis'),
      ],
      [
        edge('d', 'isWeekend', 'if', 'condition'),
        edge('s', 'items', 'sort', 'items'),
        edge('sort', 'items', 'first', 'items'),
        edge('sort', 'items', 'last', 'items'),
        edge('last', 'item', 'if', 'ifTrue'),
        edge('first', 'item', 'if', 'ifFalse'),
        edge('if', 'result', 'w', 'item'),
      ],
    );
    expect(evaluateGraph(g, { date: '2026-12-12', weather: null, items, dayTagIds: [], rng })[0]!.item.id).toBe(sweater.id);
    expect(evaluateGraph(g, { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })[0]!.item.id).toBe(tee.id);
  });

  it('returns nothing when the search is empty', () => {
    const g = graph(
      [node('s', 'clothingSearch', { itemType: 'coat' }), node('p', 'pickRandom'), node('w', 'wearThis')],
      [edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g, { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })).toEqual([]);
  });

  it('throws on a loop instead of hanging', () => {
    const g = graph(
      [node('a', 'and'), node('b', 'not'), node('s', 'clothingSearch'), node('p', 'pickRandom'), node('w', 'wearThis')],
      [edge('a', 'result', 'b', 'value'), edge('b', 'result', 'a', 'a'), edge('a', 'result', 'w', 'when'), edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(() => evaluateGraph(g, { date: '2026-12-09', weather: null, items, dayTagIds: [], rng })).toThrow(/loop/);
  });
});

describe('Merge Lists', () => {
  const hoodie = item({ id: 60, type: 'hoodie', warmth: 3 });
  const jacket = item({ id: 61, type: 'jacket', warmth: 4 });
  const coat = item({ id: 62, type: 'coat', warmth: 5 });
  const all = [hoodie, jacket, coat];
  const ctx = { date: '2026-12-09', weather: null, items: all, dayTagIds: [], rng: mulberry32(3) };

  /** Ids in a list, read back via Pick Index. */
  const idsOf = (nodes: ReturnType<typeof node>[], edges: ReturnType<typeof edge>[], listNode: string) =>
    all.flatMap((_, i) => {
      const g = graph([...nodes, node('p', 'pickIndex', { index: i }), node('w', 'wearThis')], [...edges, edge(listNode, 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')]);
      return evaluateGraph(g, ctx).map((p) => p.item.id);
    });

  it('combines two lists, A first, without duplicates', () => {
    const nodes = [node('h', 'clothingSearch', { itemType: 'hoodie' }), node('j', 'clothingSearch', { itemType: 'jacket' }), node('m', 'merge')];
    const edges = [edge('h', 'items', 'm', 'a'), edge('j', 'items', 'm', 'b')];
    expect(idsOf(nodes, edges, 'm')).toEqual([hoodie.id, jacket.id]);

    // Merging a list with itself doesn't duplicate.
    expect(idsOf([node('h', 'clothingSearch', { itemType: 'hoodie' }), node('m', 'merge')], [edge('h', 'items', 'm', 'a'), edge('h', 'items', 'm', 'b')], 'm')).toEqual([hoodie.id]);
  });

  it('chains for more lists and works with one input unwired', () => {
    const nodes = [
      node('h', 'clothingSearch', { itemType: 'hoodie' }),
      node('j', 'clothingSearch', { itemType: 'jacket' }),
      node('c', 'clothingSearch', { itemType: 'coat' }),
      node('m1', 'merge'),
      node('m2', 'merge'),
    ];
    const edges = [edge('h', 'items', 'm1', 'a'), edge('j', 'items', 'm1', 'b'), edge('m1', 'items', 'm2', 'a'), edge('c', 'items', 'm2', 'b')];
    expect(idsOf(nodes, edges, 'm2')).toEqual([hoodie.id, jacket.id, coat.id]);
    expect(idsOf([node('c', 'clothingSearch', { itemType: 'coat' }), node('m', 'merge')], [edge('c', 'items', 'm', 'b')], 'm')).toEqual([coat.id]);
  });

  it('a pick from the merged list fills that item’s own slot', () => {
    const g = graph(
      [node('h', 'clothingSearch', { itemType: 'hoodie' }), node('j', 'clothingSearch', { itemType: 'jacket' }), node('m', 'merge'), node('s', 'sort', { property: 'warmth', direction: 'desc' }), node('p', 'pickIndex', { index: 0 }), node('w', 'wearThis')],
      [edge('h', 'items', 'm', 'a'), edge('j', 'items', 'm', 'b'), edge('m', 'items', 's', 'items'), edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(evaluateGraph(g, ctx).map((p) => [p.item.id, p.item.type])).toEqual([[jacket.id, 'jacket']]);
  });
});
