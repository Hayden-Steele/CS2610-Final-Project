import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../lib/http.js';
import { isValidTimeZone } from '../lib/dates.js';
import { clearAuthCookie, requireAuth, setAuthCookie, uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { getUser, toUserDto, type UserRow } from '../services/users.js';

export const authRouter = Router();

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));
export const passwordSchema = z.string().min(8, 'Password must be at least 8 characters').max(200);

const registerSchema = z.object({
  email,
  password: passwordSchema,
  displayName: z.string().trim().max(80).optional().default(''),
  timezone: z.string().refine(isValidTimeZone, 'Unknown time zone').optional(),
});

authRouter.post('/register', async (req, res) => {
  const body = registerSchema.parse(req.body);
  req.userEmail = body.email;
  audit(req, 'auth.register_failed');
  const hash = await bcrypt.hash(body.password, 10);

  const user = await withTransaction(async (client) => {
    // Serializes sign-ups so exactly one "first" account becomes the admin.
    await client.query('SELECT pg_advisory_xact_lock(2611)');
    const { rows: existing } = await client.query('SELECT 1 FROM users WHERE email = $1', [body.email]);
    if (existing.length) throw new HttpError(409, 'An account with that email already exists');
    const { rows } = await client.query<UserRow>(
      `INSERT INTO users (email, password_hash, display_name, timezone, is_admin, last_login_at, upload_limit_bytes)
       VALUES ($1, $2, $3, COALESCE($4, 'America/Denver'), NOT EXISTS (SELECT 1 FROM users), now(),
               (SELECT default_upload_limit_bytes FROM app_settings))
       RETURNING *`,
      [body.email, hash, body.displayName, body.timezone ?? null],
    );
    const created = rows[0]!;
    // Copy the default rules (set by an admin) into the new account.
    await client.query(
      `INSERT INTO rules (user_id, name, description, priority, enabled, graph)
       SELECT $1, name, description, priority, enabled, graph FROM default_rules ORDER BY priority, id`,
      [created.id],
    );
    return created;
  });

  req.userId = user.id;
  audit(req, 'auth.register', { entityType: 'user', entityId: user.id, details: { isAdmin: user.is_admin } });
  setAuthCookie(res, user);
  res.status(201).json({ user: toUserDto(user) });
});

authRouter.post('/login', async (req, res) => {
  const body = z.object({ email, password: z.string().min(1) }).parse(req.body);
  req.userEmail = body.email;
  const { rows } = await query<UserRow>('SELECT * FROM users WHERE email = $1', [body.email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(body.password, user.password_hash))) {
    audit(req, 'auth.login_failed', { details: { reason: user ? 'wrong password' : 'unknown email' } });
    if (user) req.userId = user.id;
    throw new HttpError(401, 'Incorrect email or password');
  }
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  req.userId = user.id;
  audit(req, 'auth.login', { entityType: 'user', entityId: user.id });
  setAuthCookie(res, user);
  res.json({ user: toUserDto(user) });
});

authRouter.post('/logout', (req, res) => {
  audit(req, 'auth.logout');
  clearAuthCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ user: toUserDto(await getUser(uid(req))) });
});
