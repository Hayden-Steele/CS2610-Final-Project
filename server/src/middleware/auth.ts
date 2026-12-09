import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import { HttpError } from '../lib/http.js';

export const AUTH_COOKIE = 'outfit_token';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: number;
      isAdmin?: boolean;
    }
  }
}

interface TokenPayload {
  sub: string;
  /** users.token_version when the token was issued; a mismatch means it was revoked. */
  tv?: number;
}

export function setAuthCookie(res: Response, user: { id: number; token_version: number }) {
  const token = jwt.sign({ sub: String(user.id), tv: user.token_version }, config.jwtSecret, { expiresIn: '30d' });
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: MAX_AGE_MS,
  });
}

export function clearAuthCookie(res: Response) {
  res.clearCookie(AUTH_COOKIE, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure });
}

function readToken(req: Request): TokenPayload | null {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload & TokenPayload;
    return Number.isInteger(Number(payload.sub)) ? payload : null;
  } catch {
    return null;
  }
}

/**
 * Notes who is making the request (from the cookie, without a database check) so
 * public routes such as logout are still attributed in the activity log.
 */
export function identify(req: Request, _res: Response, next: NextFunction) {
  const payload = readToken(req);
  if (payload) req.userId = Number(payload.sub);
  next();
}

/** Requires a valid, unrevoked session for an account that still exists. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const payload = readToken(req);
  if (!payload) {
    req.userId = undefined;
    return next(new HttpError(401, 'Not logged in'));
  }
  const { rows } = await query<{ id: number; email: string; is_admin: boolean; token_version: number }>(
    'SELECT id, email, is_admin, token_version FROM users WHERE id = $1',
    [Number(payload.sub)],
  );
  const user = rows[0];
  if (!user || user.token_version !== (payload.tv ?? 0)) {
    return next(new HttpError(401, 'Session expired, please log in again'));
  }
  req.userId = user.id;
  req.userEmail = user.email;
  req.isAdmin = user.is_admin;
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.isAdmin) return next(new HttpError(403, 'Admins only'));
  next();
}

/** The authenticated user's id; only valid behind requireAuth. */
export function uid(req: Request): number {
  if (req.userId === undefined) throw new HttpError(401, 'Not logged in');
  return req.userId;
}
