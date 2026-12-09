import cookieParser from 'cookie-parser';
import express from 'express';
import { config } from './config.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import { authRouter } from './routes/auth.js';
import { itemsRouter } from './routes/items.js';
import { laundryRouter } from './routes/laundry.js';
import { outfitsRouter } from './routes/outfits.js';
import { rulesRouter } from './routes/rules.js';
import { settingsRouter } from './routes/settings.js';
import { dayTagsRouter, tagsRouter } from './routes/tags.js';
import { weatherRouter } from './routes/weather.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRouter);
  app.use('/api/items', requireAuth, itemsRouter);
  app.use('/api/rules', requireAuth, rulesRouter);
  app.use('/api/outfits', requireAuth, outfitsRouter);
  app.use('/api/laundry', requireAuth, laundryRouter);
  app.use('/api/weather', requireAuth, weatherRouter);
  app.use('/api/settings', requireAuth, settingsRouter);
  app.use('/api/tags', requireAuth, tagsRouter);
  app.use('/api/day-tags', requireAuth, dayTagsRouter);
  app.use('/api', notFoundHandler);

  // Uploaded clothing photos. Names are random UUIDs.
  app.use('/uploads', express.static(config.uploadDir, { maxAge: '7d', fallthrough: false }));

  app.use(errorHandler);
  return app;
}
