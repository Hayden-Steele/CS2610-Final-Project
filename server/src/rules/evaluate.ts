import { dayOfWeek } from '../lib/dates.js';
import { pickRandom, type Rng } from '../lib/rng.js';
import { colorFamily, colorsMatch } from './colors.js';
import { NODE_TYPE_MAP } from './nodeTypes.js';
import { RuleError, type DayWeather, type EngineItem, type GraphNode, type RuleGraph } from './types.js';

export interface EvalContext {
  date: string;
  weather: DayWeather | null;
  /** Clean items available to the rule. */
  items: EngineItem[];
  /** Day tags in effect on `date`. */
  dayTagIds: number[];
  rng: Rng;
}

export interface RulePick {
  nodeId: string;
  item: EngineItem;
}

type Value = EngineItem[] | EngineItem | number | boolean | null | undefined;
type Outputs = Record<string, Value>;

const MAX_STEPS = 10_000;

function isItem(v: unknown): v is EngineItem {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'id' in v && 'type' in v;
}
function isItemList(v: unknown): v is EngineItem[] {
  return Array.isArray(v);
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

  const listInput = (node: GraphNode, handle = 'items'): EngineItem[] => {
    const v = input(node, handle);
    return isItemList(v) ? v : [];
  };

  const outputsOf = (id: string): Outputs => {
    const cached = cache.get(id);
    if (cached) return cached;
    if (inProgress.has(id)) throw new RuleError('The rule has a loop.');
    if (++steps > MAX_STEPS) throw new RuleError('The rule is too large to evaluate.');
    const node = nodes.get(id);
    if (!node) throw new RuleError(`Missing node "${id}".`);
    inProgress.add(id);
    const result = compute(node);
    inProgress.delete(id);
    cache.set(id, result);
    return result;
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
      case 'dayHasTag':
        return { result: ctx.dayTagIds.includes(Number(field(node, 'tag'))) };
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
        const tag = Number(field(node, 'tag'));
        const keep = String(field(node, 'mode')) !== 'hasNot';
        return { items: listInput(node).filter((i) => i.tagIds.includes(tag) === keep) };
      }
      case 'colorMatch': {
        const other = input(node, 'item');
        const items = listInput(node);
        return { items: isItem(other) ? items.filter((i) => i.id !== other.id && colorsMatch(i.color, other.color)) : items };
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
