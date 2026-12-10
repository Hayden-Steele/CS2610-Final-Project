import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../lib/rng.js';
import { planDay } from '../services/planner.js';
import { evaluateGraph, perItemNodes } from './evaluate.js';
import { edge, graph, item, node } from './testUtils.js';
import type { EngineItem, GraphEdge, GraphNode } from './types.js';
import { validateGraph } from './validate.js';

const navyShirt = item({ id: 1, type: 'shirt', color: '#1f2a44', warmth: 2 });
const redShirt = item({ id: 2, type: 'shirt', color: '#c62828', warmth: 3 });
const navyJacket = item({ id: 3, type: 'jacket', color: '#22304d', warmth: 3 });
const redJacket = item({ id: 4, type: 'jacket', color: '#b71c1c', warmth: 4 });
const tanJacket = item({ id: 5, type: 'jacket', color: '#c8b48a', warmth: 5 });
const items = [navyShirt, redShirt, navyJacket, redJacket, tanJacket];
const ctx = (extra: Partial<Parameters<typeof evaluateGraph>[1]> = {}) => ({ date: '2026-12-09', weather: null, items, dayTagIds: [], rng: mulberry32(1), ...extra });

/** Appends "→ Pick Index i → Wear This" to a list node and returns the ids in the list, in order. */
function listIds(nodes: GraphNode[], edges: GraphEdge[], listNode: string, extra: Partial<Parameters<typeof evaluateGraph>[1]> = {}) {
  return items.flatMap((_, i) =>
    evaluateGraph(graph([...nodes, node('pi', 'pickIndex', { index: i }), node('w', 'wearThis')], [...edges, edge(listNode, 'items', 'pi', 'items'), edge('pi', 'item', 'w', 'item')]), ctx(extra)).map(
      (p) => p.item.id,
    ),
  );
}

/** Jackets sorted by color distance to `color` (a Color node), built with Current Item. */
function jacketsByDistanceTo(color: string, direction = 'asc') {
  const nodes = [
    node('s', 'clothingSearch', { itemType: 'jacket' }),
    node('cur', 'currentItem'),
    node('info', 'itemInfo'),
    node('target', 'color', { color }),
    node('dist', 'colorDistance'),
    node('sort', 'sortBy', { direction }),
  ];
  const edges = [
    edge('s', 'items', 'sort', 'items'),
    edge('cur', 'item', 'info', 'item'),
    edge('info', 'color', 'dist', 'a'),
    edge('target', 'color', 'dist', 'b'),
    edge('dist', 'distance', 'sort', 'key'),
  ];
  return { nodes, edges };
}

describe('Sort by Value / Filter by Condition (per-item fields)', () => {
  it('sorts by a key computed per item: color distance to a chosen color', () => {
    const { nodes, edges } = jacketsByDistanceTo('#203050');
    expect(listIds(nodes, edges, 'sort')).toEqual([navyJacket.id, redJacket.id, tanJacket.id]);
    const desc = jacketsByDistanceTo('#203050', 'desc');
    expect(listIds(desc.nodes, desc.edges, 'sort')[0]).not.toBe(navyJacket.id);
  });

  it('filters by a per-item condition', () => {
    const nodes = [
      node('s', 'clothingSearch', { itemType: 'any' }),
      node('cur', 'currentItem'),
      node('info', 'itemInfo'),
      node('cmp', 'compare', { op: 'gte', b: 4 }),
      node('f', 'filterBy'),
    ];
    const edges = [edge('s', 'items', 'f', 'items'), edge('cur', 'item', 'info', 'item'), edge('info', 'warmth', 'cmp', 'a'), edge('cmp', 'result', 'f', 'condition')];
    expect(listIds(nodes, edges, 'f')).toEqual([redJacket.id, tanJacket.id]);
  });

  it('only nodes downstream of Current Item are re-run per item', () => {
    const { nodes, edges } = jacketsByDistanceTo('#203050');
    expect([...perItemNodes(graph(nodes, edges))].sort()).toEqual(['cur', 'dist', 'info']);
  });

  it('Math combines keys (distance + warmth × 10)', () => {
    const { nodes, edges } = jacketsByDistanceTo('#203050');
    const keyed = graph(
      [...nodes, node('m', 'math', { op: 'multiply', b: 10 }), node('add', 'math', { op: 'add' })],
      [...edges.filter((e) => e.target !== 'sort' || e.targetHandle !== 'key'), edge('info', 'warmth', 'm', 'a'), edge('dist', 'distance', 'add', 'a'), edge('m', 'value', 'add', 'b'), edge('add', 'value', 'sort', 'key')],
    );
    expect(listIds(keyed.nodes, keyed.edges, 'sort')[0]).toBe(navyJacket.id);
  });
});

describe('Selected Items', () => {
  // Rule 1: wear the navy shirt. Rule 2: wear the jacket whose color is closest to the selected shirt.
  const pickShirt = graph(
    [node('s', 'clothingSearch', { itemType: 'shirt' }), node('p', 'pickIndex', { index: 0 }), node('w', 'wearThis')],
    [edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
  );
  const matchJacket = graph(
    [
      node('sel', 'selectedItems'),
      node('shirtInfo', 'itemInfo'),
      node('s', 'clothingSearch', { itemType: 'jacket' }),
      node('cur', 'currentItem'),
      node('info', 'itemInfo'),
      node('dist', 'colorDistance'),
      node('sort', 'sortBy', { direction: 'asc' }),
      node('p', 'pickIndex', { index: 0 }),
      node('w', 'wearThis'),
    ],
    [
      edge('sel', 'shirt', 'shirtInfo', 'item'),
      edge('shirtInfo', 'color', 'dist', 'b'),
      edge('cur', 'item', 'info', 'item'),
      edge('info', 'color', 'dist', 'a'),
      edge('dist', 'distance', 'sort', 'key'),
      edge('s', 'items', 'sort', 'items'),
      edge('sort', 'items', 'p', 'items'),
      edge('p', 'item', 'w', 'item'),
    ],
  );
  const run = (shirt: EngineItem) =>
    planDay({
      date: '2026-12-09',
      weather: null,
      items: [shirt, navyJacket, redJacket, tanJacket, item({ id: 9, type: 'pants' })],
      rules: [{ id: 1, name: 'Shirt', graph: pickShirt }, { id: 2, name: 'Match jacket', graph: matchJacket }],
      rng: mulberry32(1),
    });

  it('a later rule can use what an earlier rule picked', () => {
    expect(run(navyShirt).slots.find((s) => s.slot === 'jacket')?.item.id).toBe(navyJacket.id);
    expect(run(redShirt).slots.find((s) => s.slot === 'jacket')?.item.id).toBe(redJacket.id);
    expect(validateGraph(matchJacket)).toEqual([]);
  });

  it('is empty for the first rule (and random fill-ins are not included)', () => {
    expect(listIds([node('sel', 'selectedItems')], [], 'sel')).toEqual([]);
    expect(listIds([node('sel', 'selectedItems')], [], 'sel', { selected: { shirt: redShirt, jacket: tanJacket } })).toEqual([redShirt.id, tanJacket.id]);
  });
});

describe('color and math nodes', () => {
  const value = (nodes: GraphNode[], edges: GraphEdge[], from: string, handle: string) => {
    // Reads a number output by gating a pick on Compare(value op threshold).
    const g = (op: string, b: number) =>
      graph(
        [...nodes, node('cmp', 'compare', { op, b }), node('s', 'clothingSearch', { itemType: 'shirt' }), node('p', 'pickIndex', { index: 0 }), node('w', 'wearThis')],
        [...edges, edge(from, handle, 'cmp', 'a'), edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item'), edge('cmp', 'result', 'w', 'when')],
      );
    return (op: string, b: number) => evaluateGraph(g(op, b), ctx()).length === 1;
  };

  it('Color Info gives hue/saturation/lightness', () => {
    const is = value([node('c', 'color', { color: '#ff0000' }), node('ci', 'colorInfo')], [edge('c', 'color', 'ci', 'color')], 'ci', 'lightness');
    expect(is('eq', 50)).toBe(true);
    const hue = value([node('ci', 'colorInfo', { color: '#0000ff' })], [], 'ci', 'hue');
    expect(hue('eq', 240)).toBe(true);
  });

  it('Math operations, and missing inputs give no value', () => {
    const m = (op: string, a: number, b: number) => value([node('m', 'math', { op, a, b })], [], 'm', 'value');
    expect(m('add', 2, 3)('eq', 5)).toBe(true);
    expect(m('subtract', 2, 3)('eq', -1)).toBe(true);
    expect(m('power', 2, 3)('eq', 8)).toBe(true);
    expect(m('min', 2, 3)('eq', 2)).toBe(true);
    expect(m('abs', -4, 0)('eq', 4)).toBe(true);
    const div0 = m('divide', 1, 0);
    expect(div0('gte', -1e9) || div0('lt', 1e9)).toBe(false);
  });
});

describe('validation', () => {
  it('Current Item must feed a per-item input', () => {
    const stray = graph(
      [node('cur', 'currentItem'), node('w', 'wearThis')],
      [edge('cur', 'item', 'w', 'item')],
    );
    expect(validateGraph(stray).join()).toMatch(/Current Item/);
    const { nodes, edges } = jacketsByDistanceTo('#203050');
    const ok = graph([...nodes, node('p', 'pickRandom'), node('w', 'wearThis')], [...edges, edge('sort', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')]);
    expect(validateGraph(ok)).toEqual([]);
  });

  it('color fields must be hex colors', () => {
    const g = graph([node('c', 'color', { color: 'blue' }), node('s', 'clothingSearch'), node('p', 'pickRandom'), node('w', 'wearThis')], [edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')]);
    expect(validateGraph(g).join()).toMatch(/must be a color/);
  });
});
