import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { addDays, DATE_RE } from '../lib/dates.js';
import { badRequest, conflict } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { dayTagsForRange } from '../services/dayTags.js';
import { ITEM_TYPES } from '../rules/types.js';
import {
  generateOutfit,
  getSavedOutfit,
  getSavedOutfits,
  getTodayOutfit,
  planningContext,
  predictUpcoming,
  saveOutfit,
  type PlanningContext,
} from '../services/outfits.js';

export const outfitsRouter = Router();


async function todayResponse(ctx: PlanningContext) {
  return {
    date: ctx.today,
    weather: {
      day: ctx.weather.forecast?.days.find((d) => d.date === ctx.today) ?? null,
      problem: ctx.weather.problem,
      stale: ctx.weather.forecast?.stale ?? false,
    },
    locationName: ctx.user.location_name,
    outfit: await getTodayOutfit(ctx),
  };
}

outfitsRouter.get('/today', async (req, res) => {
  res.json(await todayResponse(await planningContext(uid(req))));
});

/** Throws away today's suggestion and runs the rules again with a fresh random seed. */
outfitsRouter.post('/today/regenerate', async (req, res) => {
  const ctx = await planningContext(uid(req));
  const current = await getSavedOutfit(ctx.user.id, ctx.today);
  if (current?.worn) throw conflict("Today's outfit is already marked as worn. Undo that first.");
  const plan = await generateOutfit(ctx, ctx.today, Math.random);
  audit(req, 'outfit.regenerate', { entityType: 'outfit', entityId: ctx.today, details: { items: plan.slots.map((s) => s.item.name) } });
  res.json(await todayResponse(ctx));
});

/** Manual override: the user picks today's items (at most one per slot). */
outfitsRouter.put('/today', async (req, res) => {
  const { itemIds } = z.object({ itemIds: z.array(z.number().int().positive()).max(ITEM_TYPES.length) }).parse(req.body);
  const ctx = await planningContext(uid(req));
  const current = await getSavedOutfit(ctx.user.id, ctx.today);
  if (current?.worn) throw conflict("Today's outfit is already marked as worn. Undo that first.");

  const { rows } = await query<{ id: number; type: string; name: string; wear_count: number; wear_limit: number }>(
    'SELECT id, type, name, wear_count, wear_limit FROM items WHERE user_id = $1 AND id = ANY($2)',
    [ctx.user.id, itemIds],
  );
  if (rows.length !== new Set(itemIds).size) throw badRequest('Some of those items are not in your wardrobe');
  const types = rows.map((r) => r.type);
  if (new Set(types).size !== types.length) throw badRequest('Pick at most one item per type');

  const warnings = rows.filter((r) => r.wear_count >= r.wear_limit).map((r) => `${r.name} is due for a wash.`);
  await withTransaction((client) =>
    saveOutfit(client, ctx.user.id, ctx.today, rows.map((r) => ({ itemId: r.id, reason: 'Chosen by you' })), {
      isOverride: true,
      warnings,
    }),
  );
  audit(req, 'outfit.override', { entityType: 'outfit', entityId: ctx.today, details: { items: rows.map((r) => r.name) } });
  res.json(await todayResponse(ctx));
});

/** Marks today's outfit as worn and counts a wear on each item. */
outfitsRouter.post('/today/worn', async (req, res) => {
  const ctx = await planningContext(uid(req));
  const outfit = await getTodayOutfit(ctx);
  if (!outfit.worn) {
    await withTransaction(async (client) => {
      const { rowCount } = await client.query('UPDATE outfits SET worn = TRUE WHERE id = $1 AND NOT worn', [outfit.id]);
      if (rowCount) {
        await client.query(
          'UPDATE items SET wear_count = wear_count + 1 WHERE id IN (SELECT item_id FROM outfit_items WHERE outfit_id = $1)',
          [outfit.id],
        );
      }
    });
    audit(req, 'outfit.worn', { entityType: 'outfit', entityId: ctx.today, details: { items: outfit.items.map((i) => i.name) } });
  }
  res.json(await todayResponse(ctx));
});

/** Undoes "mark worn". */
outfitsRouter.delete('/today/worn', async (req, res) => {
  const ctx = await planningContext(uid(req));
  const outfit = await getSavedOutfit(ctx.user.id, ctx.today);
  if (outfit?.worn) {
    await withTransaction(async (client) => {
      const { rowCount } = await client.query('UPDATE outfits SET worn = FALSE WHERE id = $1 AND worn', [outfit.id]);
      if (rowCount) {
        await client.query(
          'UPDATE items SET wear_count = GREATEST(wear_count - 1, 0) WHERE id IN (SELECT item_id FROM outfit_items WHERE outfit_id = $1)',
          [outfit.id],
        );
      }
    });
    audit(req, 'outfit.unworn', { entityType: 'outfit', entityId: ctx.today, details: { items: outfit.items.map((i) => i.name) } });
  }
  res.json(await todayResponse(ctx));
});

/**
 * Calendar data: saved outfits in [from, to] up to today, plus predictions
 * for today onward (within the forecast window).
 */
outfitsRouter.get('/calendar', async (req, res) => {
  const q = z
    .object({ from: z.string().regex(DATE_RE), to: z.string().regex(DATE_RE) })
    .refine((v) => v.from <= v.to && v.to <= addDays(v.from, 62), 'Range must be at most 62 days')
    .parse(req.query);
  const ctx = await planningContext(uid(req));
  const history = await getSavedOutfits(ctx.user.id, q.from, q.to < ctx.today ? q.to : ctx.today);
  let predictions: Awaited<ReturnType<typeof predictUpcoming>>['predictions'] = [];
  if (q.to >= ctx.today) {
    predictions = (await predictUpcoming(ctx)).predictions.filter((p) => p.date >= q.from && p.date <= q.to);
  }
  const dayTags = await dayTagsForRange(ctx.user.id, q.from, q.to);
  res.json({
    today: ctx.today,
    dayTags: Object.fromEntries(dayTags),
    history,
    predictions,
    weather: ctx.weather.forecast?.days ?? [],
    weatherProblem: ctx.weather.problem,
  });
});
