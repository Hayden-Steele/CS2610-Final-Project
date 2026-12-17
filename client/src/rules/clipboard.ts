import type { NodeTypeDef, RuleGraph, Tag } from '../api/types';
import { inputType, outputType, socketsCompatible } from './sockets';

/**
 * Copied nodes go on the system clipboard as JSON text, so they can be pasted into
 * another rule, another account, or another server running this app.
 */
const KIND = 'outfit-planner/rule-nodes';
const VERSION = 1;

interface ClipboardData {
  kind: typeof KIND;
  version: number;
  nodes: RuleGraph['nodes'];
  edges: RuleGraph['edges'];
  /** Names of the tags the nodes point at. Tag ids differ between accounts, so paste matches by name. */
  tags: Array<{ id: number; name: string }>;
  /** The rule's description, when the whole rule was copied. */
  description?: string;
}

const tagFields = (def: NodeTypeDef | undefined) => def?.fields.filter((f) => f.kind === 'tag').map((f) => f.id) ?? [];

/** Serializes some nodes and the wires between them. */
export function copyText(graph: RuleGraph, defs: Map<string, NodeTypeDef>, tags: Tag[], description?: string): string {
  const ids = new Set(graph.nodes.map((n) => n.id));
  const tagIds = new Set<number>();
  for (const n of graph.nodes) {
    for (const f of tagFields(defs.get(n.type))) if (typeof n.data[f] === 'number') tagIds.add(n.data[f] as number);
  }
  const data: ClipboardData = {
    kind: KIND,
    version: VERSION,
    nodes: graph.nodes,
    edges: graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
    tags: tags.filter((t) => tagIds.has(t.id)).map((t) => ({ id: t.id, name: t.name })),
    ...(description ? { description } : {}),
  };
  return JSON.stringify(data, null, 2);
}

export interface PasteResult {
  graph: RuleGraph;
  /** Node types this editor doesn't offer, which were left out. */
  skippedTypes: string[];
  /** Tag names that don't exist here; those fields were cleared. */
  missingTags: string[];
  description?: string;
}

/**
 * Reads copied nodes, giving them fresh ids and mapping tags to this account's tags by name.
 * Returns null if the text isn't copied rule nodes.
 */
export function parsePaste(text: string, defs: Map<string, NodeTypeDef>, tags: Tag[], newId: (type: string) => string): PasteResult | null {
  let data: ClipboardData;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (data?.kind !== KIND || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) return null;

  const tagNames = new Map((Array.isArray(data.tags) ? data.tags : []).map((t) => [t.id, String(t.name)]));
  const localTags = new Map(tags.map((t) => [t.name.toLowerCase(), t.id]));
  const skippedTypes = new Set<string>();
  const missingTags = new Set<string>();
  const ids = new Map<string, string>();
  const types = new Map<string, string>();
  const nodes: RuleGraph['nodes'] = [];

  for (const n of data.nodes) {
    if (!n || typeof n.id !== 'string' || typeof n.type !== 'string') continue;
    const def = defs.get(n.type);
    if (!def) {
      skippedTypes.add(n.type);
      continue;
    }
    const nodeData: Record<string, unknown> = n.data && typeof n.data === 'object' ? structuredClone(n.data) : {};
    for (const f of tagFields(def)) {
      if (nodeData[f] === undefined || nodeData[f] === '') continue;
      const name = tagNames.get(nodeData[f] as number);
      const local = name === undefined ? undefined : localTags.get(name.toLowerCase());
      if (local === undefined) {
        missingTags.add(name ?? `#${nodeData[f]}`);
        nodeData[f] = '';
      } else {
        nodeData[f] = local;
      }
    }
    const id = newId(n.type);
    ids.set(n.id, id);
    types.set(id, n.type);
    const x = Number(n.position?.x), y = Number(n.position?.y);
    nodes.push({ id, type: n.type, position: { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 }, data: nodeData });
  }

  const edges: RuleGraph['edges'] = [];
  const usedInputs = new Set<string>();
  for (const e of data.edges) {
    const source = ids.get(e?.source), target = ids.get(e?.target);
    if (!source || !target) continue;
    const from = outputType(defs, types.get(source), e.sourceHandle);
    const to = inputType(defs, types.get(target), e.targetHandle);
    const key = `${target}:${e.targetHandle}`;
    if (!from || !to || !socketsCompatible(from, to) || usedInputs.has(key)) continue;
    usedInputs.add(key);
    edges.push({ id: `${source}.${e.sourceHandle}_${target}.${e.targetHandle}`, source, sourceHandle: e.sourceHandle, target, targetHandle: e.targetHandle });
  }

  const description = typeof data.description === 'string' ? data.description.slice(0, 2000) : undefined;
  return { graph: { nodes, edges }, skippedTypes: [...skippedTypes], missingTags: [...missingTags], description };
}
