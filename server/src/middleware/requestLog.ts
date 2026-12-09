import type { NextFunction, Request, Response } from 'express';
import { normalizePath, writeLog } from '../services/activityLog.js';

export interface AuditInfo {
  action: string;
  entityType?: string;
  entityId?: string | number;
  details?: Record<string, unknown>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      audit?: AuditInfo;
      /** Known email of the person making the request (logged-in user, or the email tried at login). */
      userEmail?: string;
    }
  }
}

/** Names what a request did, for the activity log. Call it from a route handler. */
export function audit(req: Request, action: string, extra: Omit<AuditInfo, 'action'> = {}) {
  req.audit = { action, ...extra };
}

const SKIP = new Set(['/api/health']);

/** Writes one activity_logs row for every API request once its response is done. */
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const path = req.originalUrl;
  if (SKIP.has(path.split('?')[0]!)) return next();
  const started = process.hrtime.bigint();

  res.on('close', () => {
    const status = res.writableFinished ? res.statusCode : 499; // 499: client closed the connection
    const error = res.locals.errorMessage as string | undefined;
    const a = req.audit;
    writeLog({
      userId: req.userId ?? null,
      userEmail: req.userEmail ?? null,
      ip: req.ip ?? null,
      method: req.method,
      path: path.slice(0, 500),
      status,
      durationMs: Number((process.hrtime.bigint() - started) / 1_000_000n),
      action: a?.action ?? `${req.method} ${normalizePath(path)}`,
      entityType: a?.entityType ?? null,
      entityId: a?.entityId === undefined ? null : String(a.entityId),
      details: a?.details || error ? { ...(a?.details ?? {}), ...(error ? { error } : {}) } : null,
      userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
    });
  });
  next();
}
