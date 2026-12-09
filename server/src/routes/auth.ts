import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { HttpError } from '../lib/http.js';
import { isValidTimeZone } from '../lib/dates.js';
import { clearAuthCookie, requireAuth, setAuthCookie, uid } from '../middleware/auth.js';
import { getUser, toUserDto, type UserRow } from '../services/users.js';
import { STARTER_RULES } from '../rules/starters.js';

export const authRouter = Router();

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));
const password = z.string().min(8, 'Password must be at least 8 characters').max(200);

const registerSchema = z.object({
  email,
  password,
  displayName: z.string().trim().max(80).optional().default(''),
  timezone: z.string().refine(isValidTimeZone, 'Unknown time zone').optional(),
});

authRouter.post('/register', async (req, res) => {
  const body = registerSchema.parse(req.body);
  const { rows: existing } = await query('SELECT 1 FROM users WHERE email = $1', [body.email]);
  if (existing.length) throw new HttpError(409, 'An account with that email already exists');
  const hash = await bcrypt.hash(body.password, 10);
  const { rows } = await query<UserRow>(
    `INSERT INTO users (email, password_hash, display_name, timezone)
     VALUES ($1, $2, $3, COALESCE($4, 'America/Denver')) RETURNING *`,
    [body.email, hash, body.displayName, body.timezone ?? null],
  );
  const user = rows[0]!;
  // Give new users a couple of example rules (disabled) to learn from.
  for (const [i, rule] of STARTER_RULES.entries()) {
    await query('INSERT INTO rules (user_id, name, priority, enabled, graph) VALUES ($1, $2, $3, $4, $5)', [
      user.id, rule.name, i, false, JSON.stringify(rule.graph),
    ]);
  }
  setAuthCookie(res, user.id);
  res.status(201).json({ user: toUserDto(user) });
});

authRouter.post('/login', async (req, res) => {
  const body = z.object({ email, password: z.string().min(1) }).parse(req.body);
  const { rows } = await query<UserRow>('SELECT * FROM users WHERE email = $1', [body.email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(body.password, user.password_hash))) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  setAuthCookie(res, user.id);
  res.json({ user: toUserDto(user) });
});

authRouter.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ user: toUserDto(await getUser(uid(req))) });
});
