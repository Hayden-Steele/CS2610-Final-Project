import type { RuleGraph } from './types.js';

/** The example rules that seed the default_rules table (migration 006); used in tests. */
export const STARTER_RULES: Array<{ name: string; graph: RuleGraph }> = [
  {
    name: 'Cold day: warm shirt',
    graph: {
      nodes: [
        { id: 'weather', type: 'weather', position: { x: 0, y: 0 }, data: {} },
        { id: 'cold', type: 'compare', position: { x: 260, y: 0 }, data: { op: 'lt', b: 40 } },
        { id: 'search', type: 'clothingSearch', position: { x: 0, y: 220 }, data: { itemType: 'shirt' } },
        { id: 'warm', type: 'filter', position: { x: 260, y: 200 }, data: { property: 'warmth', op: 'gte', value: 4 } },
        { id: 'pick', type: 'pickRandom', position: { x: 540, y: 220 }, data: {} },
        { id: 'wear', type: 'wearThis', position: { x: 780, y: 100 }, data: {} },
      ],
      edges: [
        { id: 'e1', source: 'weather', sourceHandle: 'low', target: 'cold', targetHandle: 'a' },
        { id: 'e2', source: 'search', sourceHandle: 'items', target: 'warm', targetHandle: 'items' },
        { id: 'e3', source: 'warm', sourceHandle: 'items', target: 'pick', targetHandle: 'items' },
        { id: 'e4', source: 'pick', sourceHandle: 'item', target: 'wear', targetHandle: 'item' },
        { id: 'e5', source: 'cold', sourceHandle: 'result', target: 'wear', targetHandle: 'when' },
      ],
    },
  },
  {
    name: 'Rain: wear a jacket',
    graph: {
      nodes: [
        { id: 'weather', type: 'weather', position: { x: 0, y: 0 }, data: {} },
        { id: 'rainy', type: 'compare', position: { x: 260, y: 0 }, data: { op: 'gte', b: 50 } },
        { id: 'search', type: 'clothingSearch', position: { x: 0, y: 220 }, data: { itemType: 'jacket' } },
        { id: 'pick', type: 'pickRandom', position: { x: 280, y: 220 }, data: {} },
        { id: 'wear', type: 'wearThis', position: { x: 540, y: 100 }, data: {} },
      ],
      edges: [
        { id: 'e1', source: 'weather', sourceHandle: 'precip', target: 'rainy', targetHandle: 'a' },
        { id: 'e2', source: 'search', sourceHandle: 'items', target: 'pick', targetHandle: 'items' },
        { id: 'e3', source: 'pick', sourceHandle: 'item', target: 'wear', targetHandle: 'item' },
        { id: 'e4', source: 'rainy', sourceHandle: 'result', target: 'wear', targetHandle: 'when' },
      ],
    },
  },
];

export const BLANK_RULE_GRAPH: RuleGraph = {
  nodes: [
    { id: 'search', type: 'clothingSearch', position: { x: 0, y: 0 }, data: { itemType: 'shirt' } },
    { id: 'pick', type: 'pickRandom', position: { x: 280, y: 0 }, data: {} },
    { id: 'wear', type: 'wearThis', position: { x: 520, y: 0 }, data: {} },
  ],
  edges: [
    { id: 'e1', source: 'search', sourceHandle: 'items', target: 'pick', targetHandle: 'items' },
    { id: 'e2', source: 'pick', sourceHandle: 'item', target: 'wear', targetHandle: 'item' },
  ],
};
