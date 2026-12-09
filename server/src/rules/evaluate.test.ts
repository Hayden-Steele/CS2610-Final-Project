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
