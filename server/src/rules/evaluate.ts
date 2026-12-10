import { dayOfWeek } from '../lib/dates.js';
import { pickRandom, type Rng } from '../lib/rng.js';
import { colorDistance, colorFamily, colorsMatch, hexToHsl, HEX_RE } from './colors.js';
import { NODE_TYPE_MAP } from './nodeTypes.js';
import { ITEM_TYPES, RuleError, type DayWeather, type EngineItem, type GraphNode, type ItemType, type RuleGraph } from './types.js';

export interface EvalContext {
  date: string;
  weather: DayWeather | null;
  /** Clean items available to the rule. */
  items: EngineItem[];
  /** Day tags in effect on `date`. */
  dayTagIds: number[];
  /** Items already placed in the outfit by higher-priority rules. */
  selected?: Partial<Record<ItemType, EngineItem>>;
  rng: Rng;
}

export interface RulePick {
  nodeId: string;
  item: EngineItem;
}

/** A tag list is a plain array of tag ids; a color is a '#rrggbb' string. */
type Value = EngineItem[] | EngineItem | number[] | number | boolean | string | null | undefined;
type Outputs = Record<string, Value>;

// Per-item inputs re-run part of the graph once per item, so allow plenty of steps.
const MAX_STEPS = 200_000;

/** "nodeType:socketId" of every per-item (field) input, e.g. "sortBy:key". */
const FIELD_INPUTS = new Set(
  [...NODE_TYPE_MAP.values()].flatMap((d) => d.inputs.filter((s) => s.field).map((s) => `${d.type}:${s.id}`)),
);

/**
 * Nodes whose value depends on Current Item: everything downstream of a Current
 * Item node, stopping at the per-item inputs that bind it.
 */
export function perItemNodes(graph: RuleGraph): Set<string> {
  const types = new Map(graph.nodes.map((n) => [n.id, n.type]));
  const result = new Set(graph.nodes.filter((n) => n.type === 'currentItem').map((n) => n.id));
  const queue = [...result];
  while (queue.length) {
    const id = queue.pop()!;
    for (const e of graph.edges) {
      if (e.source !== id || result.has(e.target)) continue;
      if (FIELD_INPUTS.has(`${types.get(e.target)}:${e.targetHandle}`)) continue;
      result.add(e.target);
      queue.push(e.target);
    }
  }
  return result;
}

function isItem(v: unknown): v is EngineItem {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'id' in v && 'type' in v;
}
function isItemList(v: unknown): v is EngineItem[] {
  return Array.isArray(v) && v.every(isItem);
}
function isTagList(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'number');
}
function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function itemProperty(item: EngineItem, property: string): number {
  switch (property) {
    case 'warmth':
      return item.warmth;
    case 'wearsLeft':
      return item.wearLimit - item.wearCount;
    case 'timesWorn':
      return item.wearCount;
    default:
      throw new RuleError(`Unknown item property "${property}"`);
  }
}

export function compare(a: number | null, op: string, b: number | null): boolean {
  if (a === null || b === null) return false;
  switch (op) {
    case 'gt': return a > b;
    case 'gte': return a >= b;
    case 'lt': return a < b;
    case 'lte': return a <= b;
    case 'eq': return a === b;
    case 'neq': return a !== b;
    default: throw new RuleError(`Unknown comparison "${op}"`);
  }
}

/**
 * Evaluates one rule graph. Values are pulled lazily, starting from each
 * "Wear This" node, so an If/Else only evaluates the branch it uses.
 */
export function evaluateGraph(graph: RuleGraph, ctx: EvalContext): RulePick[] {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming = new Map(graph.edges.map((e) => [`${e.target}:${e.targetHandle}`, e]));
  const cache = new Map<string, Outputs>();
  const inProgress = new Set<string>();
  let steps = 0;

  // While a per-item input is being evaluated, `scope` holds the current item and a
  // cache for the nodes that depend on it. Other nodes keep using the shared cache.
  const perItem = perItemNodes(graph);
  let scope: { item: EngineItem; cache: Map<string, Outputs>; depth: number } | null = null;

  /** Evaluates a per-item input for one item. */
  const fieldInput = (node: GraphNode, handle: string, item: EngineItem): Value => {
    const outer = scope;
    scope = { item, cache: new Map(), depth: (outer?.depth ?? 0) + 1 };
    try {
      return input(node, handle);
    } finally {
      scope = outer;
    }
  };

  const field = (node: GraphNode, id: string): unknown => {
    const value = node.data[id];
    if (value !== undefined && value !== null && value !== '') return value;
    return NODE_TYPE_MAP.get(node.type)?.fields.find((f) => f.id === id)?.default;
  };

  const isConnected = (node: GraphNode, handle: string) => incoming.has(`${node.id}:${handle}`);

  const input = (node: GraphNode, handle: string): Value => {
    const edge = incoming.get(`${node.id}:${handle}`);
    if (!edge) return undefined;
    return outputsOf(edge.source)[edge.sourceHandle];
  };

  /** A number from an input socket, falling back to the node's inline field. */
  const numberInput = (node: GraphNode, handle: string, fieldId = handle): number | null =>
    isConnected(node, handle) ? asNumber(input(node, handle)) : asNumber(Number(field(node, fieldId)));

  /** The tag chosen in a node's tag field, as a one-element list (empty if unset). */
  const fieldTags = (node: GraphNode, fieldId = 'tag'): number[] => {
    const id = Number(field(node, fieldId));
    return Number.isInteger(id) && id > 0 ? [id] : [];
  };

  /** Tag ids from a wired socket, or the node's tag field when unwired. */
  const tagsInput = (node: GraphNode, handle: string): number[] => {
    if (!isConnected(node, handle)) return fieldTags(node);
    const v = input(node, handle);
    return isTagList(v) ? v : [];
  };

  const listInput = (node: GraphNode, handle = 'items'): EngineItem[] => {
    const v = input(node, handle);
    return isItemList(v) ? v : [];
  };

  /** A color from an input socket, falling back to the node's color field. */
  const colorInput = (node: GraphNode, handle: string, fieldId = handle): string | null => {
    const v = isConnected(node, handle) ? input(node, handle) : field(node, fieldId);
    return typeof v === 'string' && HEX_RE.test(v) ? v.toLowerCase() : null;
  };

  const outputsOf = (id: string): Outputs => {
    const store = scope && perItem.has(id) ? scope.cache : cache;
    const cached = store.get(id);
    if (cached) return cached;
    const key = `${store === cache ? 0 : scope!.depth}:${id}`;
    if (inProgress.has(key)) throw new RuleError('The rule has a loop.');
    if (++steps > MAX_STEPS) throw new RuleError('The rule is too large to evaluate.');
    const node = nodes.get(id);
    if (!node) throw new RuleError(`Missing node "${id}".`);
    inProgress.add(key);
    try {
      const result = compute(node);
      store.set(id, result);
      return result;
    } finally {
      inProgress.delete(key);
    }
  };

  const compute = (node: GraphNode): Outputs => {
    switch (node.type) {
      case 'clothingSearch': {
        const type = String(field(node, 'itemType'));
        return { items: ctx.items.filter((i) => type === 'any' || i.type === type) };
      }
      case 'weather':
        return {
          high: ctx.weather?.high ?? null,
          low: ctx.weather?.low ?? null,
          precip: ctx.weather?.precipChance ?? null,
        };
      case 'date': {
        const dow = dayOfWeek(ctx.date);
        return {
          dayOfWeek: dow,
          month: Number(ctx.date.slice(5, 7)),
          dayOfMonth: Number(ctx.date.slice(8, 10)),
          isWeekend: dow === 0 || dow === 6,
        };
      }
      case 'number':
        return { value: asNumber(Number(field(node, 'value'))) };
      case 'color': {
        const v = field(node, 'color');
        return { color: typeof v === 'string' && HEX_RE.test(v) ? v.toLowerCase() : null };
      }
      case 'currentItem':
        return { item: scope?.item ?? null };
      case 'selectedItems': {
        const selected = ctx.selected ?? {};
        return {
          items: ITEM_TYPES.flatMap((t) => (selected[t] ? [selected[t]!] : [])),
          ...Object.fromEntries(ITEM_TYPES.map((t) => [t, selected[t] ?? null])),
        };
      }
      case 'itemInfo': {
        const item = input(node, 'item');
        if (!isItem(item)) return { color: null, warmth: null, wearsLeft: null, timesWorn: null, tags: [] };
        return {
          color: item.color.toLowerCase(),
          warmth: item.warmth,
          wearsLeft: item.wearLimit - item.wearCount,
          timesWorn: item.wearCount,
          tags: [...item.tagIds],
        };
      }
      case 'sortBy': {
        const dir = String(field(node, 'direction')) === 'desc' ? -1 : 1;
        const keyed = listInput(node).map((item) => ({ item, key: asNumber(fieldInput(node, 'key', item)) }));
        keyed.sort((x, y) => {
          if (x.key === null || y.key === null) return (x.key === null ? 1 : 0) - (y.key === null ? 1 : 0) || x.item.id - y.item.id;
          return dir * (x.key - y.key) || x.item.id - y.item.id;
        });
        return { items: keyed.map((k) => k.item) };
      }
      case 'filterBy':
        return { items: listInput(node).filter((item) => fieldInput(node, 'condition', item) === true) };
      case 'colorDistance': {
        const a = colorInput(node, 'a');
        const b = colorInput(node, 'b');
        return { distance: a && b ? colorDistance(a, b) : null };
      }
      case 'colorInfo': {
        const c = colorInput(node, 'color');
        if (!c) return { hue: null, saturation: null, lightness: null };
        const { h, s, l } = hexToHsl(c);
        return { hue: h, saturation: s * 100, lightness: l * 100 };
      }
      case 'math': {
        const a = numberInput(node, 'a');
        const b = numberInput(node, 'b');
        const op = String(field(node, 'op'));
        if (a === null || (op !== 'abs' && b === null)) return { value: null };
        const r = op === 'add' ? a + b! : op === 'subtract' ? a - b! : op === 'multiply' ? a * b!
          : op === 'divide' ? (b === 0 ? null : a / b!) : op === 'min' ? Math.min(a, b!) : op === 'max' ? Math.max(a, b!)
          : op === 'abs' ? Math.abs(a) : op === 'power' ? a ** b! : null;
        return { value: asNumber(r) };
      }
      case 'dayTags':
        return { tags: [...ctx.dayTagIds] };
      case 'dayHasTag':
        return { result: ctx.dayTagIds.includes(Number(field(node, 'tag'))) };
      case 'tag':
        return { tags: fieldTags(node) };
      case 'itemTags': {
        const item = input(node, 'item');
        return { tags: isItem(item) ? [...item.tagIds] : [] };
      }
      case 'hasTag': {
        const list = input(node, 'tags');
        const have = new Set(isTagList(list) ? list : []);
        return { result: tagsInput(node, 'match').some((t) => have.has(t)) };
      }
      case 'filter': {
        const property = String(field(node, 'property'));
        const op = String(field(node, 'op'));
        const threshold = numberInput(node, 'value');
        return { items: listInput(node).filter((i) => compare(itemProperty(i, property), op, threshold)) };
      }
      case 'filterColor': {
        const color = String(field(node, 'color'));
        const keep = String(field(node, 'mode')) !== 'isNot';
        return { items: listInput(node).filter((i) => (colorFamily(i.color) === color) === keep) };
      }
      case 'filterTag': {
        const wanted = tagsInput(node, 'tags');
        const mode = String(field(node, 'mode'));
        const keep = (i: EngineItem) =>
          mode === 'hasAll'
            ? wanted.every((t) => i.tagIds.includes(t))
            : mode === 'hasNot'
              ? !wanted.some((t) => i.tagIds.includes(t))
              : wanted.some((t) => i.tagIds.includes(t));
        return { items: listInput(node).filter(keep) };
      }
      case 'colorMatch': {
        const other = input(node, 'item');
        const items = listInput(node);
        return { items: isItem(other) ? items.filter((i) => i.id !== other.id && colorsMatch(i.color, other.color)) : items };
      }
      case 'merge': {
        const seen = new Set<number>();
        const merged = [...listInput(node, 'a'), ...listInput(node, 'b')].filter((i) => !seen.has(i.id) && seen.add(i.id));
        return { items: merged };
      }
      case 'sort': {
        const property = String(field(node, 'property'));
        const dir = String(field(node, 'direction')) === 'asc' ? 1 : -1;
        const sorted = [...listInput(node)].sort(
          (a, b) => dir * (itemProperty(a, property) - itemProperty(b, property)) || a.id - b.id,
        );
        return { items: sorted };
      }
      case 'pickRandom':
        return { item: pickRandom(listInput(node), ctx.rng) };
      case 'pickIndex': {
        const list = listInput(node);
        const index = numberInput(node, 'index');
        if (index === null || list.length === 0) return { item: null };
        const i = Math.trunc(index);
        return { item: list.at(i) ?? null };
      }
      case 'count':
        return { count: listInput(node).length };
      case 'compare':
        return { result: compare(numberInput(node, 'a'), String(field(node, 'op')), numberInput(node, 'b')) };
      case 'and':
        return { result: input(node, 'a') === true && input(node, 'b') === true };
      case 'or':
        return { result: input(node, 'a') === true || input(node, 'b') === true };
      case 'not':
        return { result: input(node, 'value') !== true };
      case 'ifElse':
        return { result: input(node, 'condition') === true ? input(node, 'ifTrue') : input(node, 'ifFalse') };
      case 'wearThis':
        return {};
      default:
        throw new RuleError(`Unknown node type "${node.type}".`);
    }
  };

  const picks: RulePick[] = [];
  for (const node of graph.nodes) {
    if (node.type !== 'wearThis') continue;
    if (isConnected(node, 'when') && input(node, 'when') !== true) continue;
    const item = input(node, 'item');
    if (isItem(item)) picks.push({ nodeId: node.id, item });
  }
  return picks;
}
