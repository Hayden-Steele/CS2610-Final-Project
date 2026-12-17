import { z } from 'zod';
import { HEX_RE } from './colors.js';
import { NODE_TYPE_MAP, socketsCompatible } from './nodeTypes.js';
import type { RuleGraph } from './types.js';

export const MAX_NODES = 200;
export const MAX_EDGES = 400;
export const MAX_NOTE_LENGTH = 2000;

export const graphSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        type: z.string().min(1).max(64),
        position: z.object({ x: z.number().finite(), y: z.number().finite() }),
        data: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .max(MAX_NODES),
  edges: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        source: z.string().min(1).max(64),
        sourceHandle: z.string().min(1).max(64),
        target: z.string().min(1).max(64),
        targetHandle: z.string().min(1).max(64),
      }),
    )
    .max(MAX_EDGES),
});

/** Returns a list of human-readable problems; an empty list means the graph is valid. */
export interface UserTags {
  tagIds: Set<number>;
}

/**
 * Returns a list of human-readable problems; an empty list means the graph is valid.
 * Pass the user's tag ids to also check that tag fields point at existing tags.
 */
export function validateGraph(graph: RuleGraph, tags?: UserTags): string[] {
  const errors: string[] = [];
  const nodes = new Map<string, RuleGraph['nodes'][number]>();
  const wired = new Set(graph.edges.map((e) => `${e.target}:${e.targetHandle}`));

  for (const node of graph.nodes) {
    if (nodes.has(node.id)) errors.push(`Duplicate node id "${node.id}".`);
    nodes.set(node.id, node);
    const def = NODE_TYPE_MAP.get(node.type);
    if (!def) {
      errors.push(`Unknown node type "${node.type}".`);
      continue;
    }
    if (node.type === 'note') {
      const { text, width, height } = node.data;
      if (text !== undefined && (typeof text !== 'string' || text.length > MAX_NOTE_LENGTH)) {
        errors.push(`Notes must be text of at most ${MAX_NOTE_LENGTH} characters.`);
      }
      for (const size of [width, height]) {
        if (size !== undefined && (typeof size !== 'number' || !Number.isFinite(size) || size < 40 || size > 4000)) {
          errors.push('A note has an invalid size.');
        }
      }
    }
    for (const field of def.fields) {
      const value = node.data[field.id];
      // A field that is a fallback for a wired socket isn't used.
      if (field.socket && wired.has(`${node.id}:${field.socket}`)) continue;
      if (value === undefined && field.kind !== 'tag') continue;
      if (field.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
        errors.push(`${def.label}: "${field.label}" must be a number.`);
      }
      if (field.kind === 'color' && (typeof value !== 'string' || !HEX_RE.test(value))) {
        errors.push(`${def.label}: "${field.label}" must be a color like #3366ff.`);
      }
      if (field.kind === 'tag' && (typeof value !== 'number' || (tags && !tags.tagIds.has(value)))) {
        errors.push(`${def.label}: choose a tag.`);
      }
      if (field.kind === 'select' && !field.options?.some((o) => o.value === value)) {
        errors.push(`${def.label}: "${field.label}" has an invalid choice.`);
      }
    }
  }

  const adjacency = new Map<string, string[]>();
  const usedInputs = new Set<string>();
  for (const edge of graph.edges) {
    const src = nodes.get(edge.source);
    const dst = nodes.get(edge.target);
    if (!src || !dst) {
      errors.push('A connection points at a node that no longer exists.');
      continue;
    }
    const srcDef = NODE_TYPE_MAP.get(src.type);
    const dstDef = NODE_TYPE_MAP.get(dst.type);
    if (!srcDef || !dstDef) continue;
    const out = srcDef.outputs.find((s) => s.id === edge.sourceHandle);
    const inp = dstDef.inputs.find((s) => s.id === edge.targetHandle);
    if (!out || !inp) {
      errors.push(`A connection between ${srcDef.label} and ${dstDef.label} uses a socket that doesn't exist.`);
      continue;
    }
    if (!socketsCompatible(out.type, inp.type)) {
      errors.push(`Can't connect ${srcDef.label} "${out.label}" (${out.type}) to ${dstDef.label} "${inp.label}" (${inp.type}).`);
    }
    const inputKey = `${edge.target}:${edge.targetHandle}`;
    if (usedInputs.has(inputKey)) errors.push(`${dstDef.label} "${inp.label}" has more than one connection.`);
    usedInputs.add(inputKey);
    if (edge.source === edge.target) errors.push(`${srcDef.label} is connected to itself.`);
    adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]);
  }

  if (hasCycle([...nodes.keys()], adjacency)) {
    errors.push('The rule has a loop: a node eventually feeds back into itself.');
  }

  // Current Item only has a value inside a per-item (diamond) input.
  for (const node of graph.nodes.filter((n) => n.type === 'currentItem')) {
    if (!reachesFieldInput(node.id, graph, nodes)) {
      errors.push('"Current Item" must be wired (through other nodes) into the Key of Sort by Value or the Condition of Filter by Condition.');
    }
  }

  const outputs = graph.nodes.filter((n) => n.type === 'wearThis');
  if (outputs.length === 0) errors.push('Add at least one "Wear This" node so the rule can pick clothes.');
  for (const node of outputs) {
    if (!usedInputs.has(`${node.id}:item`)) errors.push('Every "Wear This" node needs an item connected.');
  }

  return [...new Set(errors)];
}

function hasCycle(ids: string[], adjacency: Map<string, string[]>): boolean {
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map(ids.map((id) => [id, WHITE]));
  const visit = (id: string): boolean => {
    color.set(id, GRAY);
    for (const next of adjacency.get(id) ?? []) {
      const c = color.get(next);
      if (c === GRAY) return true;
      if (c === WHITE && visit(next)) return true;
    }
    color.set(id, BLACK);
    return false;
  };
  return ids.some((id) => color.get(id) === WHITE && visit(id));
}

/** True if a path of wires from `start` ends in a per-item (field) input. */
function reachesFieldInput(start: string, graph: RuleGraph, nodes: Map<string, RuleGraph['nodes'][number]>): boolean {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of graph.edges) {
      if (e.source !== id) continue;
      const target = nodes.get(e.target);
      const socket = target && NODE_TYPE_MAP.get(target.type)?.inputs.find((s) => s.id === e.targetHandle);
      if (socket?.field) return true;
      stack.push(e.target);
    }
  }
  return false;
}
