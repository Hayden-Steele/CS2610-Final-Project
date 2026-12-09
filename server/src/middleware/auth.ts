import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from '../lib/http.js';

export const AUTH_COOKIE = 'outfit_token';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: number;
    }
  }
}

export function setAuthCookie(res: Response, userId: number) {
  const token = jwt.sign({ sub: String(userId) }, config.jwtSecret, { expiresIn: '30d' });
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

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) return next(new HttpError(401, 'Not logged in'));
  try {
    const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    const id = Number(payload.sub);
    if (!Number.isInteger(id)) throw new Error('bad subject');
    req.userId = id;
    next();
  } catch {
    next(new HttpError(401, 'Session expired, please log in again'));
  }
}

/** The authenticated user's id; only valid behind requireAuth. */
export function uid(req: Request): number {
  if (req.userId === undefined) throw new HttpError(401, 'Not logged in');
  return req.userId;
}
