export const ITEM_TYPES = ['shirt', 'hoodie', 'pants', 'jacket', 'coat'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  shirt: 'Shirt',
  hoodie: 'Hoodie',
  pants: 'Pants',
  jacket: 'Jacket',
  coat: 'Coat',
};

export interface User {
  id: number;
  email: string;
  displayName: string;
  latitude: number | null;
  longitude: number | null;
  locationName: string | null;
  timezone: string;
  isAdmin: boolean;
}

export interface AdminUser {
  id: number;
  email: string;
  displayName: string;
  isAdmin: boolean;
  locationName: string | null;
  timezone: string;
  createdAt: string;
  lastLoginAt: string | null;
  lastActivityAt: string | null;
  /** Photo storage limit in bytes; null = no limit. */
  uploadLimit: number | null;
  counts: { items: number; rules: number; outfits: number; washEvents: number; tags: number; logs: number };
  bytes: { images: number; items: number; rules: number; outfits: number; other: number; logs: number; database: number; total: number };
}

export interface LogEntry {
  id: number;
  createdAt: string;
  userId: number | null;
  userEmail: string | null;
  ip: string | null;
  method: string | null;
  path: string | null;
  status: number | null;
  durationMs: number | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  details: Record<string, unknown> | null;
  userAgent: string | null;
}

export interface LogsResponse {
  logs: LogEntry[];
  total: number;
  nextCursor: number | null;
}

export interface Item {
  id: number;
  name: string;
  type: ItemType;
  color: string;
  warmth: number;
  wearLimit: number;
  wearCount: number;
  imageUrl: string | null;
  clean: boolean;
  wearsLeft: number;
  lastWashedAt: string | null;
  createdAt: string;
  tagIds: number[];
}

/** A tag can label clothing items and/or mark days (repeating weekdays + per-date exceptions). */
export interface Tag {
  id: number;
  name: string;
  color: string;
  /** Weekdays the tag repeats on, 0 = Sunday. */
  weekdays: number[];
  itemCount: number;
}

export interface TagDateOverride {
  tagId: number;
  date: string;
  applied: boolean;
}

export interface TagCalendar {
  days: Record<string, number[]>;
  overrides: TagDateOverride[];
}

export interface OutfitItem extends Item {
  reason: string;
}

export interface Outfit {
  id: number;
  date: string;
  worn: boolean;
  isOverride: boolean;
  warnings: string[];
  items: OutfitItem[];
}

export interface DayWeather {
  date: string;
  high: number | null;
  low: number | null;
  precipChance: number | null;
  summary: string;
}

export interface TodayResponse {
  date: string;
  weather: { day: DayWeather | null; problem: string | null; stale: boolean };
  locationName: string | null;
  outfit: Outfit;
}

export interface Prediction {
  date: string;
  weather: DayWeather | null;
  warnings: string[];
  items: OutfitItem[];
}

export interface CalendarResponse {
  today: string;
  dayTags: Record<string, number[]>;
  history: Outfit[];
  predictions: Prediction[];
  weather: DayWeather[];
  weatherProblem: string | null;
}

export interface LaundryResponse {
  due: Item[];
  inUse: Item[];
  upcoming: Array<{ item: Item; dueDate: string }>;
  today: string;
}

export interface WashEvent {
  id: number;
  washedAt: string;
  itemId: number;
  name: string;
  type: ItemType;
  color: string;
}

// ----- Rules -----

export type SocketType = 'items' | 'item' | 'number' | 'boolean' | 'tags' | 'color' | 'any';

export interface SocketDef {
  id: string;
  label: string;
  type: SocketType;
  /** Per-item input, evaluated once per list item (drawn as a diamond). */
  field?: boolean;
}

export interface FieldDef {
  id: string;
  label: string;
  kind: 'select' | 'number' | 'tag' | 'color';
  default: string | number;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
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

export interface GraphNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export interface RuleGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface Rule {
  id: number;
  name: string;
  /** A note shown with the rule in the rules list. */
  description: string;
  priority: number;
  enabled: boolean;
  graph: RuleGraph;
  createdAt: string;
  updatedAt: string;
}

export interface RuleTestResponse {
  dayTagIds: number[];
  picks: Array<{ nodeId: string; item: Item }>;
  outfit: { warnings: string[]; items: OutfitItem[] };
}

export interface PhotoStorage {
  used: number;
  /** Bytes; null = no limit. */
  limit: number | null;
}
