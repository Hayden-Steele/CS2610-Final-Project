import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { addDays, DATE_RE } from '../lib/dates.js';
import { conflict, idParam, notFound } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { dateRange, loadDayTagSchedule, resolveDayTags } from '../services/dayTags.js';

const name = z.string().trim().min(1, 'Name is required').max(40);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex color like #3366ff');
const weekdays = z.array(z.number().int().min(0).max(6)).max(7).transform((d) => [...new Set(d)].sort());

/** Turns a unique-name violation into a friendly 409. */
async function uniqueName<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('You already have a tag with that name');
    throw err;
  }
}

// ---------- Clothing tags ----------

export const tagsRouter = Router();

interface TagRow {
  id: number;
  name: string;
  color: string;
  item_count?: number;
}
const toTagDto = (r: TagRow) => ({ id: r.id, name: r.name, color: r.color, itemCount: Number(r.item_count ?? 0) });

tagsRouter.get('/', async (req, res) => {
  const { rows } = await query<TagRow>(
    `SELECT t.id, t.name, t.color, (SELECT count(*) FROM item_tags it WHERE it.tag_id = t.id) AS item_count
       FROM tags t WHERE t.user_id = $1 ORDER BY lower(t.name)`,
    [uid(req)],
  );
  res.json({ tags: rows.map(toTagDto) });
});

tagsRouter.post('/', async (req, res) => {
  const body = z.object({ name, color: color.optional() }).parse(req.body);
  const { rows } = await uniqueName(() =>
    query<TagRow>('INSERT INTO tags (user_id, name, color) VALUES ($1, $2, COALESCE($3, \'#6366f1\')) RETURNING *', [
      uid(req), body.name, body.color ?? null,
    ]),
  );
  audit(req, 'tag.create', { entityType: 'tag', entityId: rows[0]!.id, details: { name: rows[0]!.name, color: rows[0]!.color } });
  res.status(201).json({ tag: toTagDto(rows[0]!) });
});

tagsRouter.put('/:id', async (req, res) => {
  const body = z.object({ name: name.optional(), color: color.optional() }).parse(req.body);
  const { rows } = await uniqueName(() =>
    query<TagRow>(
      'UPDATE tags SET name = COALESCE($1, name), color = COALESCE($2, color) WHERE id = $3 AND user_id = $4 RETURNING *',
      [body.name ?? null, body.color ?? null, idParam(req.params.id), uid(req)],
    ),
  );
  if (!rows[0]) throw notFound('Tag');
  audit(req, 'tag.update', { entityType: 'tag', entityId: rows[0].id, details: { ...body } });
  res.json({ tag: toTagDto(rows[0]) });
});

tagsRouter.delete('/:id', async (req, res) => {
  const { rows } = await query<{ id: number; name: string }>('DELETE FROM tags WHERE id = $1 AND user_id = $2 RETURNING id, name', [idParam(req.params.id), uid(req)]);
  if (!rows[0]) throw notFound('Tag');
  audit(req, 'tag.delete', { entityType: 'tag', entityId: rows[0].id, details: { name: rows[0].name } });
  res.status(204).end();
});

// ---------- Day tags ----------

export const dayTagsRouter = Router();

interface DayTagRow {
  id: number;
  name: string;
  color: string;
  weekdays: number[];
}
const toDayTagDto = (r: DayTagRow) => ({ id: r.id, name: r.name, color: r.color, weekdays: r.weekdays });

dayTagsRouter.get('/', async (req, res) => {
  const { rows } = await query<DayTagRow>('SELECT * FROM day_tags WHERE user_id = $1 ORDER BY lower(name)', [uid(req)]);
  res.json({ dayTags: rows.map(toDayTagDto) });
});

dayTagsRouter.post('/', async (req, res) => {
  const body = z.object({ name, color: color.optional(), weekdays: weekdays.optional() }).parse(req.body);
  const { rows } = await uniqueName(() =>
    query<DayTagRow>(
      `INSERT INTO day_tags (user_id, name, color, weekdays) VALUES ($1, $2, COALESCE($3, '#0ea5e9'), $4) RETURNING *`,
      [uid(req), body.name, body.color ?? null, body.weekdays ?? []],
    ),
  );
  audit(req, 'daytag.create', { entityType: 'day_tag', entityId: rows[0]!.id, details: toDayTagDto(rows[0]!) });
  res.status(201).json({ dayTag: toDayTagDto(rows[0]!) });
});

/** Which tags apply on each date in [from, to], and the per-date exceptions. */
dayTagsRouter.get('/calendar', async (req, res) => {
  const q = z
    .object({ from: z.string().regex(DATE_RE), to: z.string().regex(DATE_RE) })
    .refine((v) => v.from <= v.to && v.to <= addDays(v.from, 62), 'Range must be at most 62 days')
    .parse(req.query);
  const { tags, overrides } = await loadDayTagSchedule(uid(req), q.from, q.to);
  const days = resolveDayTags(dateRange(q.from, q.to), tags, overrides);
  res.json({ days: Object.fromEntries(days), overrides });
});

dayTagsRouter.put('/:id', async (req, res) => {
  const body = z.object({ name: name.optional(), color: color.optional(), weekdays: weekdays.optional() }).parse(req.body);
  const { rows } = await uniqueName(() =>
    query<DayTagRow>(
      `UPDATE day_tags SET name = COALESCE($1, name), color = COALESCE($2, color), weekdays = COALESCE($3, weekdays)
        WHERE id = $4 AND user_id = $5 RETURNING *`,
      [body.name ?? null, body.color ?? null, body.weekdays ?? null, idParam(req.params.id), uid(req)],
    ),
  );
  if (!rows[0]) throw notFound('Day tag');
  audit(req, 'daytag.update', { entityType: 'day_tag', entityId: rows[0].id, details: { ...body } });
  res.json({ dayTag: toDayTagDto(rows[0]) });
});

/**
 * Sets a tag on one date: "on" adds it, "off" removes it even if the weekly
 * schedule has it, "default" goes back to the weekly schedule.
 */
dayTagsRouter.put('/:id/dates/:date', async (req, res) => {
  const date = z.string().regex(DATE_RE).parse(req.params.date);
  const { state } = z.object({ state: z.enum(['on', 'off', 'default']) }).parse(req.body);
  const { rows } = await query<{ id: number; name: string }>('SELECT id, name FROM day_tags WHERE id = $1 AND user_id = $2', [idParam(req.params.id), uid(req)]);
  const tag = rows[0];
  if (!tag) throw notFound('Day tag');
  if (state === 'default') {
    await query('DELETE FROM day_tag_dates WHERE tag_id = $1 AND date = $2', [tag.id, date]);
  } else {
    await query(
      `INSERT INTO day_tag_dates (tag_id, date, applied) VALUES ($1, $2, $3)
       ON CONFLICT (tag_id, date) DO UPDATE SET applied = EXCLUDED.applied`,
      [tag.id, date, state === 'on'],
    );
  }
  audit(req, 'daytag.date_set', { entityType: 'day_tag', entityId: tag.id, details: { name: tag.name, date, state } });
  res.status(204).end();
});

dayTagsRouter.delete('/:id', async (req, res) => {
  const { rows } = await query<{ id: number; name: string }>('DELETE FROM day_tags WHERE id = $1 AND user_id = $2 RETURNING id, name', [idParam(req.params.id), uid(req)]);
  if (!rows[0]) throw notFound('Day tag');
  audit(req, 'daytag.delete', { entityType: 'day_tag', entityId: rows[0].id, details: { name: rows[0].name } });
  res.status(204).end();
});
