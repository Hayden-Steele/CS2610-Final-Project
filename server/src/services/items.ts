import { query } from '../db/pool.js';
import type { EngineItem, ItemType } from '../rules/types.js';
import { isClean, wearsLeft } from './laundry.js';

export interface ItemRow {
  id: number;
  user_id: number;
  name: string;
  type: ItemType;
  color: string;
  warmth: number;
  image_path: string | null;
  image_bytes?: number | null;
  wear_limit: number;
  wear_count: number;
  created_at: Date;
  last_washed_at?: Date | null;
  tag_ids: number[];
}

/** SELECT list that also includes the most recent wash date. */
export const ITEM_COLUMNS = `
  i.*,
  (SELECT max(w.washed_at) FROM wash_events w WHERE w.item_id = i.id) AS last_washed_at,
  COALESCE((SELECT array_agg(it.tag_id ORDER BY it.tag_id) FROM item_tags it WHERE it.item_id = i.id), '{}') AS tag_ids`;

export function toEngineItem(r: ItemRow): EngineItem {
  return { id: r.id, name: r.name, type: r.type, color: r.color, warmth: r.warmth, wearLimit: r.wear_limit, wearCount: r.wear_count, tagIds: r.tag_ids ?? [] };
}

export function toItemDto(r: ItemRow) {
  const engine = toEngineItem(r);
  return {
    ...engine,
    imageUrl: r.image_path ? `/uploads/${r.image_path}` : null,
    clean: isClean(engine),
    wearsLeft: wearsLeft(engine),
    lastWashedAt: r.last_washed_at ? r.last_washed_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
  };
}
export type ItemDto = ReturnType<typeof toItemDto>;

export async function listItems(userId: number): Promise<ItemRow[]> {
  const { rows } = await query<ItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM items i WHERE i.user_id = $1 ORDER BY i.type, i.name, i.id`,
    [userId],
  );
  return rows;
}
