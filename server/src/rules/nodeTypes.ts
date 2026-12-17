/**
 * Node definitions for the rule editor. The client fetches these from
 * GET /api/rules/node-types and builds its palette and sockets from them,
 * so this file is the single source of truth for what nodes exist.
 */
import { COLOR_FAMILIES } from './colors.js';
import { ITEM_TYPES } from './types.js';

export type SocketType = 'items' | 'item' | 'number' | 'boolean' | 'tags' | 'color' | 'any';

export interface SocketDef {
  id: string;
  label: string;
  type: SocketType;
  /**
   * A per-item input (drawn as a diamond): it is evaluated once for every item in the
   * node's list, with Current Item set to that item.
   */
  field?: boolean;
}

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldDef {
  id: string;
  label: string;
  /** 'tag' fields hold the id of one of the user's tags. */
  kind: 'select' | 'number' | 'tag' | 'color';
  default: string | number;
  options?: FieldOption[];
  min?: number;
  max?: number;
  step?: number;
  /** When set, the field is an inline fallback for this input socket and is hidden once it's wired. */
  socket?: string;
}

export type NodeCategory = 'input' | 'list' | 'color' | 'logic' | 'output' | 'note';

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

const SLOT_LABELS: Record<(typeof ITEM_TYPES)[number], string> = { shirt: 'Shirt', hoodie: 'Hoodie', pants: 'Pants', jacket: 'Jacket', coat: 'Coat' };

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
        options: [opt('any', 'Any'), opt('shirt', 'Shirts'), opt('hoodie', 'Hoodies'), opt('pants', 'Pants'), opt('jacket', 'Jackets'), opt('coat', 'Coats')],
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
    type: 'dayTags',
    label: 'Day Tags',
    category: 'input',
    description: 'The tags on the day being planned (from your Schedule).',
    inputs: [],
    outputs: [{ id: 'tags', label: 'Tags', type: 'tags' }],
    fields: [],
  },
  {
    type: 'dayHasTag',
    label: 'Day Has Tag',
    category: 'input',
    description: 'True when the day being planned has the tag (shortcut for Day Tags → Has Tag).',
    inputs: [],
    outputs: [{ id: 'result', label: 'Has tag', type: 'boolean' }],
    fields: [{ id: 'tag', label: 'Tag', kind: 'tag', default: '' }],
  },
  {
    type: 'tag',
    label: 'Tag',
    category: 'input',
    description: 'One of your tags.',
    inputs: [],
    outputs: [{ id: 'tags', label: 'Tag', type: 'tags' }],
    fields: [{ id: 'tag', label: 'Tag', kind: 'tag', default: '' }],
  },
  {
    type: 'color',
    label: 'Color',
    category: 'input',
    description: 'A color you pick.',
    inputs: [],
    outputs: [{ id: 'color', label: 'Color', type: 'color' }],
    fields: [{ id: 'color', label: 'Color', kind: 'color', default: '#808080' }],
  },
  {
    type: 'currentItem',
    label: 'Current Item',
    category: 'input',
    description:
      'The item being scored right now. Only works inside the diamond inputs of Sort by Value and Filter by Condition, which evaluate it once per item.',
    inputs: [],
    outputs: [{ id: 'item', label: 'Item', type: 'item' }],
    fields: [],
  },
  {
    type: 'selectedItems',
    label: 'Selected Items',
    category: 'input',
    description:
      'The outfit picked so far by higher-priority rules (random shirt/pants fill-ins happen after all rules, so they are not included).',
    inputs: [],
    outputs: [
      { id: 'items', label: 'All selected', type: 'items' },
      ...ITEM_TYPES.map((t) => ({ id: t, label: SLOT_LABELS[t], type: 'item' as const })),
    ],
    fields: [],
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
    label: 'Filter by Tags',
    category: 'list',
    description: 'Keep items that have any, all, or none of the tags. Wire in Day Tags to match clothes to the day.',
    inputs: [
      { id: 'items', label: 'Items', type: 'items' },
      { id: 'tags', label: 'Tags', type: 'tags' },
    ],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [
      {
        id: 'mode', label: 'Keep', kind: 'select', default: 'has',
        options: [opt('has', 'Has any'), opt('hasAll', 'Has all'), opt('hasNot', 'Has none')],
      },
      { id: 'tag', label: 'Tag', kind: 'tag', default: '', socket: 'tags' },
    ],
  },
  {
    type: 'itemTags',
    label: 'Item Tags',
    category: 'list',
    description: "An item's tags.",
    inputs: [{ id: 'item', label: 'Item', type: 'item' }],
    outputs: [{ id: 'tags', label: 'Tags', type: 'tags' }],
    fields: [],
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
    type: 'merge',
    label: 'Merge Lists',
    category: 'list',
    description: 'Combine two item lists into one (A first, then B; duplicates removed). Chain merges for more lists.',
    inputs: [
      { id: 'a', label: 'A', type: 'items' },
      { id: 'b', label: 'B', type: 'items' },
    ],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [],
  },
  {
    type: 'itemInfo',
    label: 'Item Info',
    category: 'list',
    description: "An item's color, warmth, wear counts and tags.",
    inputs: [{ id: 'item', label: 'Item', type: 'item' }],
    outputs: [
      { id: 'color', label: 'Color', type: 'color' },
      { id: 'warmth', label: 'Warmth', type: 'number' },
      { id: 'wearsLeft', label: 'Wears left', type: 'number' },
      { id: 'timesWorn', label: 'Times worn', type: 'number' },
      { id: 'tags', label: 'Tags', type: 'tags' },
    ],
    fields: [],
  },
  {
    type: 'sortBy',
    label: 'Sort by Value',
    category: 'list',
    description:
      'Sort items by a number you compute per item: build the Key from Current Item (e.g. Current Item → Item Info → Color Distance). Items with no value go last.',
    inputs: [
      { id: 'items', label: 'Items', type: 'items' },
      { id: 'key', label: 'Key', type: 'number', field: true },
    ],
    outputs: [{ id: 'items', label: 'Items', type: 'items' }],
    fields: [{ id: 'direction', label: 'Order', kind: 'select', default: 'asc', options: [opt('asc', 'Lowest first'), opt('desc', 'Highest first')] }],
  },
  {
    type: 'filterBy',
    label: 'Filter by Condition',
    category: 'list',
    description: 'Keep items for which a condition you build from Current Item is true.',
    inputs: [
      { id: 'items', label: 'Items', type: 'items' },
      { id: 'condition', label: 'Condition', type: 'boolean', field: true },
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

  // ---------- Color ----------
  {
    type: 'colorDistance',
    label: 'Color Distance',
    category: 'color',
    description:
      'How different two colors look (CIEDE2000): 0 = identical, ~1 = barely noticeable, 10+ = clearly different, ~100 = black vs white.',
    inputs: [
      { id: 'a', label: 'A', type: 'color' },
      { id: 'b', label: 'B', type: 'color' },
    ],
    outputs: [{ id: 'distance', label: 'Distance', type: 'number' }],
    fields: [
      { id: 'a', label: 'A', kind: 'color', default: '#808080', socket: 'a' },
      { id: 'b', label: 'B', kind: 'color', default: '#808080', socket: 'b' },
    ],
  },
  {
    type: 'colorInfo',
    label: 'Color Info',
    category: 'color',
    description: 'Hue (0–360°), saturation and lightness (0–100) of a color.',
    inputs: [{ id: 'color', label: 'Color', type: 'color' }],
    outputs: [
      { id: 'hue', label: 'Hue', type: 'number' },
      { id: 'saturation', label: 'Saturation', type: 'number' },
      { id: 'lightness', label: 'Lightness', type: 'number' },
    ],
    fields: [{ id: 'color', label: 'Color', kind: 'color', default: '#808080', socket: 'color' }],
  },

  // ---------- Logic ----------
  {
    type: 'math',
    label: 'Math',
    category: 'logic',
    description: 'Arithmetic on two numbers. Missing inputs give no value.',
    inputs: [
      { id: 'a', label: 'A', type: 'number' },
      { id: 'b', label: 'B', type: 'number' },
    ],
    outputs: [{ id: 'value', label: 'Value', type: 'number' }],
    fields: [
      {
        id: 'op', label: 'Operation', kind: 'select', default: 'add',
        options: [
          opt('add', 'A + B'), opt('subtract', 'A − B'), opt('multiply', 'A × B'), opt('divide', 'A ÷ B'),
          opt('min', 'Minimum'), opt('max', 'Maximum'), opt('abs', 'Absolute A'), opt('power', 'A ^ B'),
        ],
      },
      { id: 'a', label: 'A', kind: 'number', default: 0, socket: 'a' },
      { id: 'b', label: 'B', kind: 'number', default: 0, socket: 'b' },
    ],
  },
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
    type: 'hasTag',
    label: 'Has Tag',
    category: 'logic',
    description: 'True when the tag list contains the tag (any of them, if a list is wired in).',
    inputs: [
      { id: 'tags', label: 'Tags', type: 'tags' },
      { id: 'match', label: 'Tag', type: 'tags' },
    ],
    outputs: [{ id: 'result', label: 'Result', type: 'boolean' }],
    fields: [{ id: 'tag', label: 'Tag', kind: 'tag', default: '', socket: 'match' }],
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
  {
    type: 'note',
    label: 'Note',
    category: 'note',
    description: 'A sticky note to explain part of the rule. It does nothing when the rule runs.',
    inputs: [],
    outputs: [],
    fields: [],
  },
];

export const NODE_TYPE_MAP = new Map(NODE_TYPES.map((n) => [n.type, n]));

export function socketsCompatible(from: SocketType, to: SocketType): boolean {
  return from === to || from === 'any' || to === 'any';
}
