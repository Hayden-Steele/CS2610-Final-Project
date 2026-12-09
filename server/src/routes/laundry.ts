import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { badRequest } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { listItems, toItemDto } from '../services/items.js';
import { isClean } from '../services/laundry.js';
import { planningContext, predictUpcoming } from '../services/outfits.js';

export const laundryRouter = Router();

/**
 * due: dirty items (worn as many times as their limit allows).
 * inUse: worn at least once but still wearable.
 * upcoming: items the predictions say will become due soon, with the date.
 */
laundryRouter.get('/', async (req, res) => {
  const ctx = await planningContext(uid(req));
  const items = (await listItems(ctx.user.id)).map(toItemDto);
  const { dueDates } = await predictUpcoming(ctx);
  const byId = new Map(items.map((i) => [i.id, i]));
  const upcoming = [...dueDates.entries()]
    .filter(([id]) => byId.get(id)?.clean)
    .map(([id, date]) => ({ item: byId.get(id)!, dueDate: date }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  res.json({
    due: items.filter((i) => !isClean(i)),
    inUse: items.filter((i) => isClean(i) && i.wearCount > 0),
    upcoming,
    today: ctx.today,
  });
});

/** Marks items as washed: resets wear counts and records a wash event. */
laundryRouter.post('/washed', async (req, res) => {
  const { itemIds } = z.object({ itemIds: z.array(z.number().int().positive()).min(1).max(500) }).parse(req.body);
  const userId = uid(req);
  const washed = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: number; name: string }>(
      'UPDATE items SET wear_count = 0 WHERE user_id = $1 AND id = ANY($2) RETURNING id, name',
      [userId, itemIds],
    );
    if (rows.length !== new Set(itemIds).size) throw badRequest('Some of those items are not in your wardrobe');
    await client.query('INSERT INTO wash_events (item_id) SELECT unnest($1::int[])', [rows.map((r) => r.id)]);
    return rows;
  });
  audit(req, 'laundry.washed', { details: { items: washed.map((r) => ({ id: r.id, name: r.name })) } });
  res.json({ washed: washed.length });
});

laundryRouter.get('/history', async (req, res) => {
  const { rows } = await query<{ id: number; washed_at: Date; item_id: number; name: string; type: string; color: string }>(
    `SELECT w.id, w.washed_at, i.id AS item_id, i.name, i.type, i.color
       FROM wash_events w JOIN items i ON i.id = w.item_id
      WHERE i.user_id = $1 ORDER BY w.washed_at DESC LIMIT 50`,
    [uid(req)],
  );
  res.json({
    events: rows.map((r) => ({ id: r.id, washedAt: r.washed_at.toISOString(), itemId: r.item_id, name: r.name, type: r.type, color: r.color })),
  });
});
