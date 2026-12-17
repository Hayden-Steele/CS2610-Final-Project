import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, query, withTransaction, type Queryable } from '../db/pool.js';
import { badRequest, idParam, notFound } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { ITEM_TYPES } from '../rules/types.js';
import { ITEM_COLUMNS, listItems, toItemDto, type ItemRow } from '../services/items.js';
import { assertPhotoFits, backfillImageSizes, photoUsage } from '../services/uploads.js';

export const itemsRouter = Router();

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${IMAGE_TYPES[file.mimetype] ?? ''}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES[file.mimetype]) cb(null, true);
    else cb(badRequest('Images must be JPEG, PNG, WebP or GIF'));
  },
});

const itemSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  type: z.enum(ITEM_TYPES),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex color like #3366ff'),
  warmth: z.coerce.number().int().min(1).max(5),
  wearLimit: z.coerce.number().int().min(1).max(100),
  wearCount: z.coerce.number().int().min(0).max(1000).optional(),
  /** Sent as a JSON array string, since items are posted as multipart form data. */
  tagIds: z
    .preprocess((v) => {
      if (typeof v !== 'string') return v;
      try {
        return JSON.parse(v || '[]');
      } catch {
        return v;
      }
    }, z.array(z.number().int().positive()).max(50))
    .optional(),
});

/** Replaces an item's tags, ignoring ids that aren't the user's tags. */
async function setItemTags(db: Queryable, userId: number, itemId: number, tagIds: number[]) {
  await db.query('DELETE FROM item_tags WHERE item_id = $1', [itemId]);
  await db.query(
    'INSERT INTO item_tags (item_id, tag_id) SELECT $1, id FROM tags WHERE user_id = $2 AND id = ANY($3)',
    [itemId, userId, tagIds],
  );
}
const updateSchema = itemSchema.partial().extend({
  removeImage: z.enum(['true', 'false']).optional(),
});

async function removeUpload(file: string | null | undefined) {
  if (!file) return;
  await fs.rm(path.join(config.uploadDir, path.basename(file)), { force: true }).catch(() => {});
}

async function getOwnedItem(userId: number, id: number): Promise<ItemRow> {
  const { rows } = await query<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items i WHERE i.id = $1 AND i.user_id = $2`, [id, userId]);
  if (!rows[0]) throw notFound('Item');
  return rows[0];
}

itemsRouter.get('/', async (req, res) => {
  res.json({ items: (await listItems(uid(req))).map(toItemDto) });
});

/** The user's photo storage use and limit (null = no limit). */
itemsRouter.get('/storage', async (req, res) => {
  await backfillImageSizes();
  res.json(await photoUsage(pool, uid(req)));
});

itemsRouter.get('/:id', async (req, res) => {
  res.json({ item: toItemDto(await getOwnedItem(uid(req), idParam(req.params.id))) });
});

itemsRouter.post('/', upload.single('image'), async (req, res) => {
  try {
    const body = itemSchema.parse(req.body);
    const userId = uid(req);
    if (req.file) await backfillImageSizes();
    const id = await withTransaction(async (client) => {
      if (req.file) await assertPhotoFits(client, userId, req.file.size);
      const { rows } = await client.query<{ id: number }>(
        `INSERT INTO items (user_id, name, type, color, warmth, wear_limit, wear_count, image_path, image_bytes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [userId, body.name, body.type, body.color.toLowerCase(), body.warmth, body.wearLimit, body.wearCount ?? 0, req.file?.filename ?? null, req.file?.size ?? null],
      );
      await setItemTags(client, userId, rows[0]!.id, body.tagIds ?? []);
      return rows[0]!.id;
    });
    audit(req, 'item.create', {
      entityType: 'item',
      entityId: id,
      details: { name: body.name, type: body.type, tagIds: body.tagIds ?? [], image: req.file ? { bytes: req.file.size, mimetype: req.file.mimetype } : null },
    });
    res.status(201).json({ item: toItemDto(await getOwnedItem(userId, id)) });
  } catch (err) {
    await removeUpload(req.file?.filename);
    throw err;
  }
});

itemsRouter.put('/:id', upload.single('image'), async (req, res) => {
  try {
    const userId = uid(req);
    const existing = await getOwnedItem(userId, idParam(req.params.id));
    const body = updateSchema.parse(req.body);
    let imagePath = existing.image_path;
    let imageBytes = existing.image_bytes ?? null;
    if (req.file || body.removeImage === 'true') {
      imagePath = req.file?.filename ?? null;
      imageBytes = req.file?.size ?? null;
    }

    if (req.file) await backfillImageSizes();
    await withTransaction(async (client) => {
      if (req.file) await assertPhotoFits(client, userId, req.file.size, existing.id);
      await client.query(
        `UPDATE items SET name = $1, type = $2, color = $3, warmth = $4, wear_limit = $5, wear_count = $6, image_path = $7,
                image_bytes = $10
          WHERE id = $8 AND user_id = $9`,
        [
          body.name ?? existing.name,
          body.type ?? existing.type,
          (body.color ?? existing.color).toLowerCase(),
          body.warmth ?? existing.warmth,
          body.wearLimit ?? existing.wear_limit,
          body.wearCount ?? existing.wear_count,
          imagePath,
          existing.id,
          userId,
          imageBytes,
        ],
      );
      if (body.tagIds) await setItemTags(client, userId, existing.id, body.tagIds);
    });
    if (imagePath !== existing.image_path) await removeUpload(existing.image_path);
    const before: Record<string, unknown> = {
      name: existing.name, type: existing.type, color: existing.color, warmth: existing.warmth,
      wearLimit: existing.wear_limit, wearCount: existing.wear_count, tagIds: existing.tag_ids,
    };
    const changes: Record<string, unknown> = Object.fromEntries(
      Object.entries(body)
        .filter(([k, v]) => k !== 'removeImage' && v !== undefined && JSON.stringify(v) !== JSON.stringify(before[k]))
        .map(([k, v]) => [k, { from: before[k], to: v }]),
    );
    if (imagePath !== existing.image_path) changes.image = { from: existing.image_path ? 'photo' : null, to: req.file ? { bytes: req.file.size } : null };
    audit(req, 'item.update', { entityType: 'item', entityId: existing.id, details: { name: existing.name, changes } });
    res.json({ item: toItemDto(await getOwnedItem(userId, existing.id)) });
  } catch (err) {
    await removeUpload(req.file?.filename);
    throw err;
  }
});

itemsRouter.delete('/:id', async (req, res) => {
  const item = await getOwnedItem(uid(req), idParam(req.params.id));
  await query('DELETE FROM items WHERE id = $1', [item.id]);
  await removeUpload(item.image_path);
  audit(req, 'item.delete', { entityType: 'item', entityId: item.id, details: { name: item.name, type: item.type } });
  res.status(204).end();
});
