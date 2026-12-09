import type { EngineItem, GraphEdge, GraphNode, RuleGraph } from './types.js';

let nextId = 1;
export function item(partial: Partial<EngineItem> & Pick<EngineItem, 'type'>): EngineItem {
  const id = partial.id ?? nextId++;
  return { id, name: `${partial.type} ${id}`, color: '#808080', warmth: 3, wearLimit: 2, wearCount: 0, tagIds: [], ...partial };
}

export function node(id: string, type: string, data: Record<string, unknown> = {}): GraphNode {
  return { id, type, position: { x: 0, y: 0 }, data };
}

export function edge(source: string, sourceHandle: string, target: string, targetHandle: string): GraphEdge {
  return { id: `${source}.${sourceHandle}->${target}.${targetHandle}`, source, sourceHandle, target, targetHandle };
}

export function graph(nodes: GraphNode[], edges: GraphEdge[]): RuleGraph {
  return { nodes, edges };
}
