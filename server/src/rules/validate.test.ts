import { describe, expect, it } from 'vitest';
import { STARTER_RULES, BLANK_RULE_GRAPH } from './starters.js';
import { edge, graph, node } from './testUtils.js';
import { validateGraph } from './validate.js';

describe('validateGraph', () => {
  it('accepts the starter rules', () => {
    for (const r of STARTER_RULES) expect(validateGraph(r.graph)).toEqual([]);
    expect(validateGraph(BLANK_RULE_GRAPH)).toEqual([]);
  });

  it('accepts notes and checks their text and size', () => {
    const base = BLANK_RULE_GRAPH;
    const withNote = (data: Record<string, unknown>) => ({ ...base, nodes: [...base.nodes, node('n', 'note', data)] });
    expect(validateGraph(withNote({ text: 'Picks a random shirt', width: 220, height: 120 }))).toEqual([]);
    expect(validateGraph(withNote({}))).toEqual([]);
    expect(validateGraph(withNote({ text: 'x'.repeat(2001) })).join()).toMatch(/Notes must be text/);
    expect(validateGraph(withNote({ text: 42 })).join()).toMatch(/Notes must be text/);
    expect(validateGraph(withNote({ width: -5 })).join()).toMatch(/invalid size/);
  });

  it('requires a Wear This node with an item', () => {
    expect(validateGraph(graph([node('s', 'clothingSearch')], []))).toContainEqual(expect.stringMatching(/Wear This/));
    expect(validateGraph(graph([node('w', 'wearThis')], []))).toContainEqual(expect.stringMatching(/needs an item/));
  });

  it('rejects mismatched socket types', () => {
    const errors = validateGraph(graph([node('n', 'number'), node('w', 'wearThis')], [edge('n', 'value', 'w', 'item')]));
    expect(errors.join()).toMatch(/Can't connect/);
  });

  it('rejects loops', () => {
    const g = graph(
      [node('a', 'and'), node('b', 'not'), node('s', 'clothingSearch'), node('p', 'pickRandom'), node('w', 'wearThis')],
      [edge('a', 'result', 'b', 'value'), edge('b', 'result', 'a', 'a'), edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    expect(validateGraph(g).join()).toMatch(/loop/);
  });

  it('rejects unknown nodes, bad handles, bad field values and double-wired inputs', () => {
    const g = graph(
      [node('x', 'teleport'), node('s', 'clothingSearch', { itemType: 'hats' }), node('s2', 'clothingSearch'), node('p', 'pickRandom'), node('w', 'wearThis')],
      [edge('s', 'nope', 'p', 'items'), edge('s2', 'items', 'p', 'items'), edge('s', 'items', 'p', 'items'), edge('p', 'item', 'w', 'item')],
    );
    const errors = validateGraph(g).join('\n');
    expect(errors).toMatch(/Unknown node type/);
    expect(errors).toMatch(/invalid choice/);
    expect(errors).toMatch(/doesn't exist/);
    expect(errors).toMatch(/more than one connection/);
  });
});
