import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { query, type Queryable } from '../db/pool.js';
import { HttpError } from '../lib/http.js';

/** Largest photo storage limit an admin can set (1 TiB). */
export const MAX_UPLOAD_LIMIT = 1024 ** 4;

/** Fills in image_bytes for photos uploaded before sizes were recorded. */
export async function backfillImageSizes() {
  const { rows } = await query<{ id: number; image_path: string }>(
    'SELECT id, image_path FROM items WHERE image_path IS NOT NULL AND image_bytes IS NULL LIMIT 500',
  );
  for (const r of rows) {
    const size = await fs
      .stat(path.join(config.uploadDir, path.basename(r.image_path)))
      .then((s) => s.size)
      .catch(() => 0);
    await query('UPDATE items SET image_bytes = $1 WHERE id = $2', [size, r.id]);
  }
}

/** Bytes of photos the user has stored (optionally not counting one item's photo) and their limit (null = none). */
export async function photoUsage(db: Queryable, userId: number, exceptItemId = 0, lock = false) {
  const { rows } = await db.query<{ limit: string | null }>(
    `SELECT upload_limit_bytes AS limit FROM users WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [userId],
  );
  const { rows: used } = await db.query<{ used: string }>(
    'SELECT COALESCE(sum(image_bytes), 0)::bigint AS used FROM items WHERE user_id = $1 AND id <> $2',
    [userId, exceptItemId],
  );
  const limit = rows[0]?.limit;
  return { used: Number(used[0]!.used), limit: limit === null || limit === undefined ? null : Number(limit) };
}

/** Matches the client's formatBytes: "512 B", "3.4 MB". */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/**
 * Throws if adding a photo of `bytes` would put the user over their limit.
 * Call inside a transaction: it locks the user row so parallel uploads can't both slip under.
 * Pass the item whose photo is being replaced, so its old photo isn't counted.
 */
export async function assertPhotoFits(db: Queryable, userId: number, bytes: number, replacingItemId?: number) {
  const { used, limit } = await photoUsage(db, userId, replacingItemId, true);
  if (limit === null || used + bytes <= limit) return;
  throw new HttpError(
    413,
    `Not enough photo storage: this photo is ${formatBytes(bytes)} and you have ${formatBytes(Math.max(0, limit - used))} of ${formatBytes(limit)} left. Delete some photos or ask an admin for more space.`,
  );
}
