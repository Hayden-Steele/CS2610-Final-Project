/**
 * Node definitions for the rule editor. The client fetches these from
 * GET /api/rules/node-types and builds its palette and sockets from them,
 * so this file is the single source of truth for what nodes exist.
 */
import { COLOR_FAMILIES } from './colors.js';

export type SocketType = 'items' | 'item' | 'number' | 'boolean' | 'any';

export interface SocketDef {
  id: string;
  label: string;
  type: SocketType;
}

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldDef {
  id: string;
  label: string;
  /** itemTag / dayTag fields hold a tag id chosen from the user's own tags. */
  kind: 'select' | 'number' | 'itemTag' | 'dayTag';
  default: string | number;
  options?: FieldOption[];
  min?: number;
  max?: number;
  step?: number;
  /** When set, the field is an inline fallback for this input socket and is hidden once it's wired. */
  socket?: string;
}

export type NodeCategory = 'input' | 'list' | 'logic' | 'output';

export interface NodeTypeDef {
  type: string;
  label: string;
  category: NodeCategory;
  description: string;
  inputs: SocketDef[];
  outputs: SocketDef[];
  fields: FieldDef[];
}

const opt = (value: string, label = value): FieldOption => ({ value, label });

export const COMPARE_OPS: FieldOption[] = [
  opt('gt', '>'), opt('gte', '≥'), opt('lt', '<'), opt('lte', '≤'), opt('eq', '='), opt('neq', '≠'),
];

const ITEM_PROPERTIES: FieldOption[] = [
  opt('warmth', 'Warmth (1–5)'),
  opt('wearsLeft', 'Wears left before wash'),
  opt('timesWorn', 'Times worn since wash'),
];

export const NODE_TYPES: NodeTypeDef[] = [
  // ---------- Inputs ----------
  {
    type: 'clothingSearch',
    label: 'Clothing Search',
    category: 'input',
    description: 'All clean items of a type from your wardrobe.',
    inputs: [],
    outputs: [{ id: 'items', label: 'Clean items', type: 'items' }],
    fields: [
      {
        id: 'itemType', label: 'Type', kind: 'select', default: 'shirt',
        options: [opt('any', 'Any'), opt('shirt', 'Shirts'), opt('pants', 'Pants'), opt('jacket', 'Jackets'), opt('coat', 'Coats')],
      },
    ],
  },
  {
    type: 'weather',
    label: 'Weather',
    category: 'input',
    description: "The forecast for the day being planned (°F). Empty if no forecast is available.",
    inputs: [],
    outputs: [
      { id: 'high', label: 'High °F', type: 'number' },
      { id: 'low', label: 'Low °F', type: 'number' },
      { id: 'precip', label: 'Precip chance %', type: 'number' },
    ],
    fields: [],
  },
  {
    type: 'date',
    label: 'Date',
    category: 'input',
    description: 'Calendar facts about the day being planned.',
    inputs: [],
    outputs: [
      { id: 'dayOfWeek', label: 'Day of week (0=Sun)', type: 'number' },
      { id: 'month', label: 'Month (1–12)', type: 'number' },
      { id: 'dayOfMonth', label: 'Day of month', type: 'number' },
      { id: 'isWeekend', label: 'Is weekend', type: 'boolean' },
    ],
    fields: [],
  },
  {
    type: 'dayHasTag',
    label: 'Day Has Tag',
    category: 'input',
    description: 'True when the day being planned has a day tag (from your schedule).',
    inputs: [],
    outputs: [{ id: 'result', label: 'Has tag', type: 'boolean' }],
    fields: [{ id: 'tag', label: 'Day tag', kind: 'dayTag', default: '' }],
  },
  {
    type: 'number',
    label: 'Number',
    category: 'input',
    description: 'A constant number.',
    inputs: [],
    outputs: [{ id: 'value', label: 'Value', type: 'number' }],
    fields: [{ id: 'value', label: 'Value', kind: 'number', default: 0 }],
  },

  // ---------- Lists ----------
  {
    type: 'filter',
    label: 'Filter',
    category: 'list',
    description: 'Keep only items whose property passes the comparison.',
    inputs: [
      { id: 'items', label: 'Items', type: 'items' },
      { id: 'value', label: 'Value', type: 'number' },
    ],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [
      { id: 'property', label: 'Property', kind: 'select', default: 'warmth', options: ITEM_PROPERTIES },
      { id: 'op', label: 'Is', kind: 'select', default: 'gte', options: COMPARE_OPS },
      { id: 'value', label: 'Value', kind: 'number', default: 3, socket: 'value' },
    ],
  },
  {
    type: 'filterColor',
    label: 'Filter by Color',
    category: 'list',
    description: 'Keep (or drop) items of a color family.',
    inputs: [{ id: 'items', label: 'Items', type: 'items' }],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [
      { id: 'mode', label: 'Mode', kind: 'select', default: 'is', options: [opt('is', 'Color is'), opt('isNot', 'Color is not')] },
      { id: 'color', label: 'Color', kind: 'select', default: 'blue', options: COLOR_FAMILIES.map((c) => opt(c, c[0]!.toUpperCase() + c.slice(1))) },
    ],
  },
  {
    type: 'filterTag',
    label: 'Filter by Tag',
    category: 'list',
    description: 'Keep (or drop) items with a clothing tag.',
    inputs: [{ id: 'items', label: 'Items', type: 'items' }],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [
      { id: 'mode', label: 'Mode', kind: 'select', default: 'has', options: [opt('has', 'Has tag'), opt('hasNot', "Doesn't have tag")] },
      { id: 'tag', label: 'Tag', kind: 'itemTag', default: '' },
    ],
  },
  {
    type: 'colorMatch',
    label: 'Matches Color',
    category: 'list',
    description: 'Keep items whose color goes with another item (neutrals match anything).',
    inputs: [
      { id: 'items', label: 'Items', type: 'items' },
      { id: 'item', label: 'Match with', type: 'item' },
    ],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [],
  },
  {
    type: 'sort',
    label: 'Sort',
    category: 'list',
    description: 'Order items by a property.',
    inputs: [{ id: 'items', label: 'Items', type: 'items' }],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [
      { id: 'property', label: 'By', kind: 'select', default: 'warmth', options: ITEM_PROPERTIES },
      { id: 'direction', label: 'Order', kind: 'select', default: 'desc', options: [opt('asc', 'Lowest first'), opt('desc', 'Highest first')] },
    ],
  },
  {
    type: 'pickRandom',
    label: 'Pick Random',
    category: 'list',
    description: 'One random item from the list.',
    inputs: [{ id: 'items', label: 'Items', type: 'items' }],
    outputs: [{ id: 'item', label: 'Item', type: 'item' }],
    fields: [],
  },
  {
    type: 'pickIndex',
    label: 'Pick Index',
    category: 'list',
    description: 'The item at a position. 0 is first, -1 is last.',
    inputs: [
      { id: 'items', label: 'Items', type: 'items' },
      { id: 'index', label: 'Index', type: 'number' },
    ],
    outputs: [{ id: 'item', label: 'Item', type: 'item' }],
    fields: [{ id: 'index', label: 'Index', kind: 'number', default: 0, step: 1, socket: 'index' }],
  },
  {
    type: 'count',
    label: 'Count',
    category: 'list',
    description: 'How many items are in the list.',
    inputs: [{ id: 'items', label: 'Items', type: 'items' }],
    outputs: [{ id: 'count', label: 'Count', type: 'number' }],
    fields: [],
  },

  // ---------- Logic ----------
  {
    type: 'compare',
    label: 'Compare',
    category: 'logic',
    description: 'Compare two numbers. False if either is missing.',
    inputs: [
      { id: 'a', label: 'A', type: 'number' },
      { id: 'b', label: 'B', type: 'number' },
    ],
    outputs: [{ id: 'result', label: 'Result', type: 'boolean' }],
    fields: [
      { id: 'a', label: 'A', kind: 'number', default: 0, socket: 'a' },
      { id: 'op', label: 'A is', kind: 'select', default: 'lt', options: COMPARE_OPS },
      { id: 'b', label: 'B', kind: 'number', default: 40, socket: 'b' },
    ],
  },
  {
    type: 'and',
    label: 'AND',
    category: 'logic',
    description: 'True when both inputs are true.',
    inputs: [
      { id: 'a', label: 'A', type: 'boolean' },
      { id: 'b', label: 'B', type: 'boolean' },
    ],
    outputs: [{ id: 'result', label: 'Result', type: 'boolean' }],
    fields: [],
  },
  {
    type: 'or',
    label: 'OR',
    category: 'logic',
    description: 'True when either input is true.',
    inputs: [
      { id: 'a', label: 'A', type: 'boolean' },
      { id: 'b', label: 'B', type: 'boolean' },
    ],
    outputs: [{ id: 'result', label: 'Result', type: 'boolean' }],
    fields: [],
  },
  {
    type: 'not',
    label: 'NOT',
    category: 'logic',
    description: 'Flips true and false.',
    inputs: [{ id: 'value', label: 'Value', type: 'boolean' }],
    outputs: [{ id: 'result', label: 'Result', type: 'boolean' }],
    fields: [],
  },
  {
    type: 'ifElse',
    label: 'If / Else',
    category: 'logic',
    description: 'Passes through one of two values depending on a condition.',
    inputs: [
      { id: 'condition', label: 'Condition', type: 'boolean' },
      { id: 'ifTrue', label: 'If true', type: 'any' },
      { id: 'ifFalse', label: 'If false', type: 'any' },
    ],
    outputs: [{ id: 'result', label: 'Result', type: 'any' }],
    fields: [],
  },

  // ---------- Output ----------
  {
    type: 'wearThis',
    label: 'Wear This',
    category: 'output',
    description: "Puts the item in the outfit slot for its type, unless an earlier rule already filled it. 'Only if' is optional.",
    inputs: [
      { id: 'item', label: 'Item', type: 'item' },
      { id: 'when', label: 'Only if', type: 'boolean' },
    ],
    outputs: [],
    fields: [],
  },
];

export const NODE_TYPE_MAP = new Map(NODE_TYPES.map((n) => [n.type, n]));

export function socketsCompatible(from: SocketType, to: SocketType): boolean {
  return from === to || from === 'any' || to === 'any';
}
