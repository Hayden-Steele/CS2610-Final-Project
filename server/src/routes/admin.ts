import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction } from '../db/pool.js';
import { badRequest, idParam, notFound } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { searchLogs } from '../services/activityLog.js';
import { backfillImageSizes, MAX_UPLOAD_LIMIT } from '../services/uploads.js';
import { getUser, type UserRow } from '../services/users.js';
import { passwordSchema } from './auth.js';
import { defaultRulesRouter } from './defaultRules.js';

export const adminRouter = Router();

adminRouter.use('/default-rules', defaultRulesRouter);

/**
 * Per-user usage. Database bytes are the stored size of the user's rows
 * (pg_column_size), not including index overhead.
 */
const USAGE_SQL = `
  SELECT u.id, u.email, u.display_name, u.is_admin, u.location_name, u.timezone, u.created_at, u.last_login_at, u.upload_limit_bytes,
    (SELECT count(*) FROM items WHERE user_id = u.id)::int AS items,
    (SELECT count(*) FROM rules WHERE user_id = u.id)::int AS rules,
    (SELECT count(*) FROM outfits WHERE user_id = u.id)::int AS outfits,
    (SELECT count(*) FROM wash_events w JOIN items i ON i.id = w.item_id WHERE i.user_id = u.id)::int AS wash_events,
    (SELECT count(*) FROM tags WHERE user_id = u.id)::int AS tags,
    (SELECT count(*) FROM activity_logs WHERE user_id = u.id)::int AS logs,
    (SELECT max(created_at) FROM activity_logs WHERE user_id = u.id) AS last_activity_at,
    COALESCE((SELECT sum(image_bytes) FROM items WHERE user_id = u.id), 0)::bigint AS image_bytes,
    COALESCE((SELECT sum(pg_column_size(l.*)) FROM activity_logs l WHERE l.user_id = u.id), 0)::bigint AS log_bytes,
    COALESCE((SELECT sum(pg_column_size(i.*)) FROM items i WHERE i.user_id = u.id), 0)::bigint AS item_bytes,
    COALESCE((SELECT sum(pg_column_size(r.*)) FROM rules r WHERE r.user_id = u.id), 0)::bigint AS rule_bytes,
    (COALESCE((SELECT sum(pg_column_size(o.*)) FROM outfits o WHERE o.user_id = u.id), 0)
      + COALESCE((SELECT sum(pg_column_size(oi.*)) FROM outfit_items oi JOIN outfits o ON o.id = oi.outfit_id WHERE o.user_id = u.id), 0))::bigint AS outfit_bytes,
    (pg_column_size(u.*)
      + COALESCE((SELECT sum(pg_column_size(w.*)) FROM wash_events w JOIN items i ON i.id = w.item_id WHERE i.user_id = u.id), 0)
      + COALESCE((SELECT sum(pg_column_size(t.*)) FROM tags t WHERE t.user_id = u.id), 0)
      + COALESCE((SELECT sum(pg_column_size(it.*)) FROM item_tags it JOIN items i ON i.id = it.item_id WHERE i.user_id = u.id), 0)
      + COALESCE((SELECT sum(pg_column_size(td.*)) FROM tag_dates td JOIN tags t ON t.id = td.tag_id WHERE t.user_id = u.id), 0))::bigint AS other_bytes
  FROM users u`;

interface UsageRow {
  id: number;
  email: string;
  display_name: string;
  is_admin: boolean;
  location_name: string | null;
  timezone: string;
  created_at: Date;
  last_login_at: Date | null;
  upload_limit_bytes: string | null;
  items: number;
  rules: number;
  outfits: number;
  wash_events: number;
  tags: number;
  logs: number;
  last_activity_at: Date | null;
  image_bytes: string;
  log_bytes: string;
  item_bytes: string;
  rule_bytes: string;
  outfit_bytes: string;
  other_bytes: string;
}

function toAdminUser(r: UsageRow) {
  const bytes = {
    images: Number(r.image_bytes),
    items: Number(r.item_bytes),
    rules: Number(r.rule_bytes),
    outfits: Number(r.outfit_bytes),
    other: Number(r.other_bytes),
    logs: Number(r.log_bytes),
  };
  const database = bytes.items + bytes.rules + bytes.outfits + bytes.other;
  return {
    id: r.id,
    email: r.email,
    displayName: r.display_name,
    isAdmin: r.is_admin,
    locationName: r.location_name,
    timezone: r.timezone,
    createdAt: r.created_at.toISOString(),
    lastLoginAt: r.last_login_at?.toISOString() ?? null,
    lastActivityAt: r.last_activity_at?.toISOString() ?? null,
    /** Photo storage limit in bytes; null = no limit. */
    uploadLimit: r.upload_limit_bytes === null ? null : Number(r.upload_limit_bytes),
    counts: { items: r.items, rules: r.rules, outfits: r.outfits, washEvents: r.wash_events, tags: r.tags, logs: r.logs },
    bytes: { ...bytes, database, total: database + bytes.images + bytes.logs },
  };
}

async function getAdminUser(id: number) {
  const { rows } = await query<UsageRow>(`${USAGE_SQL} WHERE u.id = $1`, [id]);
  if (!rows[0]) throw notFound('User');
  return toAdminUser(rows[0]);
}

adminRouter.get('/users', async (req, res) => {
  const { q } = z.object({ q: z.string().trim().max(100).optional() }).parse(req.query);
  await backfillImageSizes();
  const { rows } = await query<UsageRow>(
    `${USAGE_SQL} ${q ? 'WHERE u.email ILIKE $1 OR u.display_name ILIKE $1' : ''} ORDER BY u.id`,
    q ? [`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`] : [],
  );
  audit(req, 'admin.users_view', { details: q ? { q } : undefined });
  res.json({ users: rows.map(toAdminUser) });
});

adminRouter.get('/users/:id', async (req, res) => {
  const id = idParam(req.params.id);
  await backfillImageSizes();
  audit(req, 'admin.user_view', { entityType: 'user', entityId: id });
  res.json({ user: await getAdminUser(id) });
});

/** Deletes a user and everything they own (rows cascade; photos are removed from disk). */
adminRouter.delete('/users/:id', async (req, res) => {
  const id = idParam(req.params.id);
  if (id === uid(req)) throw badRequest("You can't delete your own account");
  const target = await getAdminUser(id);
  const { rows: images } = await query<{ image_path: string }>('SELECT image_path FROM items WHERE user_id = $1 AND image_path IS NOT NULL', [id]);

  await withTransaction(async (client) => {
    // Logs are kept as an audit trail; stamp the email so they stay identifiable.
    await client.query('UPDATE activity_logs SET user_email = $1 WHERE user_id = $2 AND user_email IS NULL', [target.email, id]);
    await client.query('DELETE FROM users WHERE id = $1', [id]);
  });
  await Promise.all(images.map((i) => fs.rm(path.join(config.uploadDir, path.basename(i.image_path)), { force: true }).catch(() => {})));

  audit(req, 'admin.user_delete', {
    entityType: 'user',
    entityId: id,
    details: { email: target.email, counts: target.counts, bytes: target.bytes.total, photosRemoved: images.length },
  });
  res.status(204).end();
});

/** Sets a new password (or generates one) and signs the user out everywhere. */
adminRouter.post('/users/:id/reset-password', async (req, res) => {
  const id = idParam(req.params.id);
  const body = z.object({ password: passwordSchema.optional() }).parse(req.body ?? {});
  const user = await getUser(id);
  const generated = body.password ? null : crypto.randomBytes(9).toString('base64url');
  const hash = await bcrypt.hash(body.password ?? generated!, 10);
  await query('UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2', [hash, id]);
  audit(req, 'admin.password_reset', { entityType: 'user', entityId: id, details: { email: user.email, generated: !!generated } });
  res.json({ password: generated });
});

/** Bytes of photo storage; null means no limit. */
const uploadLimitSchema = z.number().int().min(0).max(MAX_UPLOAD_LIMIT).nullable();

adminRouter.put('/users/:id/upload-limit', async (req, res) => {
  const id = idParam(req.params.id);
  const { uploadLimit } = z.object({ uploadLimit: uploadLimitSchema }).parse(req.body);
  const before = await getAdminUser(id);
  await query('UPDATE users SET upload_limit_bytes = $1 WHERE id = $2', [uploadLimit, id]);
  audit(req, 'admin.upload_limit_change', {
    entityType: 'user',
    entityId: id,
    details: { email: before.email, from: before.uploadLimit, to: uploadLimit },
  });
  res.json({ user: await getAdminUser(id) });
});

// ---------- site settings ----------

const getSettings = async () => {
  const { rows } = await query<{ default_upload_limit_bytes: string | null }>('SELECT default_upload_limit_bytes FROM app_settings');
  const v = rows[0]?.default_upload_limit_bytes ?? null;
  return { defaultUploadLimit: v === null ? null : Number(v) };
};

adminRouter.get('/settings', async (_req, res) => {
  res.json({ settings: await getSettings() });
});

/** The default photo storage limit is copied to accounts created afterwards; existing accounts keep theirs. */
adminRouter.put('/settings', async (req, res) => {
  const { defaultUploadLimit } = z.object({ defaultUploadLimit: uploadLimitSchema }).parse(req.body);
  const before = await getSettings();
  await query('UPDATE app_settings SET default_upload_limit_bytes = $1', [defaultUploadLimit]);
  audit(req, 'admin.settings_change', { details: { defaultUploadLimit: { from: before.defaultUploadLimit, to: defaultUploadLimit } } });
  res.json({ settings: await getSettings() });
});

adminRouter.put('/users/:id/admin', async (req, res) => {
  const id = idParam(req.params.id);
  const { isAdmin } = z.object({ isAdmin: z.boolean() }).parse(req.body);
  if (id === uid(req) && !isAdmin) throw badRequest("You can't remove your own admin access");
  const { rows } = await query<UserRow>('UPDATE users SET is_admin = $1 WHERE id = $2 RETURNING *', [isAdmin, id]);
  if (!rows[0]) throw notFound('User');
  audit(req, 'admin.role_change', { entityType: 'user', entityId: id, details: { email: rows[0].email, isAdmin } });
  res.json({ user: await getAdminUser(id) });
});

// ---------- logs ----------

const logQuerySchema = z.object({
  userId: z.coerce.number().int().positive().optional(),
  user: z.string().trim().max(200).optional(),
  action: z.string().trim().max(100).optional(),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
  status: z.enum(['2xx', '3xx', '4xx', '5xx']).optional(),
  ip: z.string().trim().max(100).optional(),
  q: z.string().trim().max(200).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

adminRouter.get('/logs', async (req, res) => {
  // Empty query-string values mean "no filter".
  const raw = Object.fromEntries(Object.entries(req.query).filter(([, v]) => v !== ''));
  const filters = logQuerySchema.parse(raw);
  audit(req, 'admin.logs_view', { details: filters });
  res.json(await searchLogs(filters));
});

/** Distinct action names, for the filter dropdown. */
adminRouter.get('/logs/actions', async (req, res) => {
  const { rows } = await query<{ action: string; count: string }>(
    `SELECT action, count(*) AS count FROM activity_logs
      WHERE action NOT LIKE '% %' GROUP BY action ORDER BY action`,
  );
  audit(req, 'admin.logs_actions');
  res.json({ actions: rows.map((r) => ({ action: r.action, count: Number(r.count) })) });
});

