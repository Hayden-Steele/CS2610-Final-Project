import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { addDays, DATE_RE } from '../lib/dates.js';
import { conflict, idParam, notFound } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { dateRange, loadTagSchedule, resolveDayTags } from '../services/dayTags.js';

/**
 * Tags label clothing items and/or days. A tag marks days by repeating on
 * weekdays, plus per-date exceptions (tag_dates).
 */
export const tagsRouter = Router();

const name = z.string().trim().min(1, 'Name is required').max(40);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex color like #3366ff');
const weekdays = z.array(z.number().int().min(0).max(6)).max(7).transform((d) => [...new Set(d)].sort());

interface TagRow {
  id: number;
  name: string;
  color: string;
  weekdays: number[];
  item_count?: string | number;
}
const toTagDto = (r: TagRow) => ({ id: r.id, name: r.name, color: r.color, weekdays: r.weekdays, itemCount: Number(r.item_count ?? 0) });

/** Turns a unique-name violation into a friendly 409. */
async function uniqueName<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('You already have a tag with that name');
    throw err;
  }
}

tagsRouter.get('/', async (req, res) => {
  const { rows } = await query<TagRow>(
    `SELECT t.id, t.name, t.color, t.weekdays, (SELECT count(*) FROM item_tags it WHERE it.tag_id = t.id) AS item_count
       FROM tags t WHERE t.user_id = $1 ORDER BY lower(t.name)`,
    [uid(req)],
  );
  res.json({ tags: rows.map(toTagDto) });
});

tagsRouter.post('/', async (req, res) => {
  const body = z.object({ name, color: color.optional(), weekdays: weekdays.optional() }).parse(req.body);
  const { rows } = await uniqueName(() =>
    query<TagRow>(
      `INSERT INTO tags (user_id, name, color, weekdays) VALUES ($1, $2, COALESCE($3, '#6366f1'), $4) RETURNING *`,
      [uid(req), body.name, body.color ?? null, body.weekdays ?? []],
    ),
  );
  audit(req, 'tag.create', { entityType: 'tag', entityId: rows[0]!.id, details: toTagDto(rows[0]!) });
  res.status(201).json({ tag: toTagDto(rows[0]!) });
});

/** Which tags apply on each date in [from, to], and the per-date exceptions. */
tagsRouter.get('/calendar', async (req, res) => {
  const q = z
    .object({ from: z.string().regex(DATE_RE), to: z.string().regex(DATE_RE) })
    .refine((v) => v.from <= v.to && v.to <= addDays(v.from, 62), 'Range must be at most 62 days')
    .parse(req.query);
  const { tags, overrides } = await loadTagSchedule(uid(req), q.from, q.to);
  const days = resolveDayTags(dateRange(q.from, q.to), tags, overrides);
  res.json({ days: Object.fromEntries(days), overrides });
});

tagsRouter.put('/:id', async (req, res) => {
  const body = z.object({ name: name.optional(), color: color.optional(), weekdays: weekdays.optional() }).parse(req.body);
  const { rows } = await uniqueName(() =>
    query<TagRow>(
      `UPDATE tags SET name = COALESCE($1, name), color = COALESCE($2, color), weekdays = COALESCE($3, weekdays)
        WHERE id = $4 AND user_id = $5 RETURNING *`,
      [body.name ?? null, body.color ?? null, body.weekdays ?? null, idParam(req.params.id), uid(req)],
    ),
  );
  if (!rows[0]) throw notFound('Tag');
  audit(req, 'tag.update', { entityType: 'tag', entityId: rows[0].id, details: { name: rows[0].name, ...body } });
  res.json({ tag: toTagDto(rows[0]) });
});

/**
 * Sets a tag on one date: "on" adds it, "off" removes it even if the weekly
 * schedule has it, "default" goes back to the weekly schedule.
 */
tagsRouter.put('/:id/dates/:date', async (req, res) => {
  const date = z.string().regex(DATE_RE).parse(req.params.date);
  const { state } = z.object({ state: z.enum(['on', 'off', 'default']) }).parse(req.body);
  const { rows } = await query<{ id: number; name: string }>('SELECT id, name FROM tags WHERE id = $1 AND user_id = $2', [idParam(req.params.id), uid(req)]);
  const tag = rows[0];
  if (!tag) throw notFound('Tag');
  if (state === 'default') {
    await query('DELETE FROM tag_dates WHERE tag_id = $1 AND date = $2', [tag.id, date]);
  } else {
    await query(
      `INSERT INTO tag_dates (tag_id, date, applied) VALUES ($1, $2, $3)
       ON CONFLICT (tag_id, date) DO UPDATE SET applied = EXCLUDED.applied`,
      [tag.id, date, state === 'on'],
    );
  }
  audit(req, 'tag.date_set', { entityType: 'tag', entityId: tag.id, details: { name: tag.name, date, state } });
  res.status(204).end();
});

tagsRouter.delete('/:id', async (req, res) => {
  const { rows } = await query<{ id: number; name: string }>(
    'DELETE FROM tags WHERE id = $1 AND user_id = $2 RETURNING id, name',
    [idParam(req.params.id), uid(req)],
  );
  if (!rows[0]) throw notFound('Tag');
  audit(req, 'tag.delete', { entityType: 'tag', entityId: rows[0].id, details: { name: rows[0].name } });
  res.status(204).end();
});
