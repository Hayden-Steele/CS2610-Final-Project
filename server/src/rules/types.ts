/** Outfit slots, in display order. */
export const ITEM_TYPES = ['shirt', 'hoodie', 'pants', 'jacket', 'coat'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

/** The parts of a clothing item the engine needs. */
export interface EngineItem {
  id: number;
  name: string;
  type: ItemType;
  color: string;
  warmth: number;
  wearLimit: number;
  wearCount: number;
  tagIds: number[];
}

export interface DayWeather {
  date: string;
  high: number | null;
  low: number | null;
  /** Highest chance of precipitation during the day, 0-100. */
  precipChance: number | null;
  summary: string;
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

export class RuleError extends Error {}
