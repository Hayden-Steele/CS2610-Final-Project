import { pool, query } from '../db/pool.js';

/** One row of activity_logs. */
export interface LogEntry {
  createdAt: Date;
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

const COLUMNS = [
  'created_at', 'user_id', 'user_email', 'ip', 'method', 'path', 'status',
  'duration_ms', 'action', 'entity_type', 'entity_id', 'details', 'user_agent',
] as const;

const FLUSH_MS = 1000;
const BATCH_SIZE = 250;
const MAX_QUEUE = 20_000;
const MAX_DETAILS_CHARS = 8_000;

let queue: LogEntry[] = [];
let timer: NodeJS.Timeout | null = null;
let flushing: Promise<void> | null = null;

/** Turns /api/items/12/dates/2026-12-09 into /api/items/:id/dates/:date, for default action names. */
export function normalizePath(path: string): string {
  return path
    .split('?')[0]!
    .replace(/\/\d{4}-\d{2}-\d{2}(?=\/|$)/g, '/:date')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .replace(/\/[0-9a-f-]{36}(\.\w+)?(?=\/|$)/gi, '/:file');
}

const SECRET_KEYS = /pass(word)?|token|secret|authorization|cookie/i;

/** Removes secrets and caps the size of details before they are stored. */
export function sanitizeDetails(details: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!details) return null;
  const clean = JSON.parse(
    JSON.stringify(details, (key, value) => (key && SECRET_KEYS.test(key) ? '[redacted]' : value)),
  ) as Record<string, unknown>;
  const text = JSON.stringify(clean);
  return text.length > MAX_DETAILS_CHARS ? { truncated: true, preview: text.slice(0, MAX_DETAILS_CHARS) } : clean;
}

/** Queues a log entry. Entries are written in batches so logging never slows requests down. */
export function writeLog(entry: Partial<LogEntry> & { action: string }) {
  const full: LogEntry = {
    createdAt: new Date(),
    userId: null,
    userEmail: null,
    ip: null,
    method: null,
    path: null,
    status: null,
    durationMs: null,
    entityType: null,
    entityId: null,
    userAgent: null,
    ...entry,
    details: sanitizeDetails(entry.details),
  };
  if (queue.length >= MAX_QUEUE) {
    queue.shift();
    if (queue.length % 1000 === 0) console.warn('Activity log queue is full; dropping oldest entries');
  }
  queue.push(full);
  if (queue.length >= BATCH_SIZE) void flushLogs();
  else if (!timer) timer = setTimeout(() => void flushLogs(), FLUSH_MS);
}

/** Logs an event that isn't tied to a request (startup, background failures, ...). */
export function logEvent(action: string, details?: Record<string, unknown>) {
  writeLog({ action, details: details ?? null });
}

async function insertBatch(batch: LogEntry[]) {
  const params: unknown[] = [];
  const rows = batch.map((e) => {
    const values = [
      e.createdAt, e.userId, e.userEmail, e.ip, e.method, e.path, e.status,
      e.durationMs, e.action, e.entityType, e.entityId, e.details ? JSON.stringify(e.details) : null, e.userAgent,
    ];
    const placeholders = values.map((v) => {
      params.push(v);
      return `$${params.length}`;
    });
    return `(${placeholders.join(', ')})`;
  });
  await pool.query(`INSERT INTO activity_logs (${COLUMNS.join(', ')}) VALUES ${rows.join(', ')}`, params);
}

export async function flushLogs(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (flushing) await flushing;
  if (queue.length === 0) return;
  const pending = queue;
  queue = [];
  flushing = (async () => {
    for (let i = 0; i < pending.length; i += BATCH_SIZE) {
      try {
        await insertBatch(pending.slice(i, i + BATCH_SIZE));
      } catch (err) {
        console.error('Failed to write activity logs:', (err as Error).message);
      }
    }
  })();
  await flushing;
  flushing = null;
}

/** Deletes logs older than `days` (0 keeps everything). */
export async function pruneLogs(days: number): Promise<number> {
  if (days <= 0) return 0;
  const { rowCount } = await query(`DELETE FROM activity_logs WHERE created_at < now() - make_interval(days => $1)`, [days]);
  return rowCount ?? 0;
}

// ---------- querying ----------

export interface LogFilters {
  userId?: number;
  user?: string;
  action?: string;
  method?: string;
  status?: '2xx' | '3xx' | '4xx' | '5xx';
  ip?: string;
  q?: string;
  from?: string;
  to?: string;
  before?: number;
  limit?: number;
}

/** Builds the WHERE clause for a log search. Every value is a bound parameter. */
export function buildLogWhere(f: LogFilters): { where: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    clauses.push(sql.replaceAll('?', `$${params.length}`));
  };
  const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  if (f.userId !== undefined) add('l.user_id = ?', f.userId);
  if (f.user) add('(l.user_email ILIKE ? OR u.email ILIKE ?)', like(f.user));
  if (f.action) {
    // "item." matches every item action; otherwise an exact match.
    if (f.action.endsWith('.')) add("l.action LIKE ? ESCAPE '\\'", `${f.action.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    else add('l.action = ?', f.action);
  }
  if (f.method) add('l.method = ?', f.method.toUpperCase());
  if (f.status) {
    const base = Number(f.status[0]) * 100;
    add('l.status >= ?', base);
    add('l.status < ?', base + 100);
  }
  if (f.ip) add('l.ip ILIKE ?', like(f.ip));
  if (f.q) add('(l.path ILIKE ? OR l.action ILIKE ? OR l.details::text ILIKE ?)', like(f.q));
  if (f.from) add('l.created_at >= ?', f.from);
  if (f.to) add('l.created_at <= ?', f.to);

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return { where, params };
}

export interface LogRow {
  id: string;
  created_at: Date;
  user_id: number | null;
  user_email: string | null;
  current_email: string | null;
  ip: string | null;
  method: string | null;
  path: string | null;
  status: number | null;
  duration_ms: number | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  user_agent: string | null;
}

export async function searchLogs(f: LogFilters) {
  const limit = Math.min(Math.max(f.limit ?? 100, 1), 500);
  const { where, params } = buildLogWhere(f);
  const pageWhere = f.before ? `${where ? `${where} AND` : 'WHERE'} l.id < $${params.length + 1}` : where;
  const pageParams = f.before ? [...params, f.before] : params;

  const [{ rows }, { rows: count }] = await Promise.all([
    query<LogRow>(
      `SELECT l.*, u.email AS current_email
         FROM activity_logs l LEFT JOIN users u ON u.id = l.user_id
         ${pageWhere}
        ORDER BY l.id DESC
        LIMIT ${limit + 1}`,
      pageParams,
    ),
    query<{ total: string }>(`SELECT count(*) AS total FROM activity_logs l LEFT JOIN users u ON u.id = l.user_id ${where}`, params),
  ]);
  const page = rows.slice(0, limit);
  return {
    logs: page.map((r) => ({
      id: Number(r.id),
      createdAt: r.created_at.toISOString(),
      userId: r.user_id,
      userEmail: r.current_email ?? r.user_email,
      ip: r.ip,
      method: r.method,
      path: r.path,
      status: r.status,
      durationMs: r.duration_ms,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      details: r.details,
      userAgent: r.user_agent,
    })),
    total: Number(count[0]?.total ?? 0),
    nextCursor: rows.length > limit ? Number(page[page.length - 1]!.id) : null,
  };
}
