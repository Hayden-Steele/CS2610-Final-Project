import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { HttpError } from '../lib/http.js';

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: 'Not found' });
}

// Express recognizes error handlers by their 4-argument signature.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  // Saved for the activity log.
  res.locals.errorMessage = err instanceof Error ? err.message : String(err);
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`);
    res.status(400).json({ error: 'Invalid request', details });
    return;
  }
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `Upload failed: ${err.message}` });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
}
