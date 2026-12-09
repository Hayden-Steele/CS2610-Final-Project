import fs from 'node:fs/promises';
import { createApp } from './app.js';
import { config } from './config.js';
import { runMigrations } from './db/migrate.js';
import { pool } from './db/pool.js';
import { flushLogs, logEvent, pruneLogs } from './services/activityLog.js';

const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000;

async function prune() {
  const removed = await pruneLogs(config.logRetentionDays).catch((err) => {
    console.error('Log pruning failed:', err);
    return 0;
  });
  if (removed) logEvent('system.logs_pruned', { removed, olderThanDays: config.logRetentionDays });
}

async function main() {
  await fs.mkdir(config.uploadDir, { recursive: true });
  if (config.migrateOnStart) await runMigrations();
  const server = createApp().listen(config.port, () => {
    console.log(`Outfit Planner API listening on http://localhost:${config.port}`);
    logEvent('system.start', { port: config.port, logRetentionDays: config.logRetentionDays });
  });
  void prune();
  setInterval(() => void prune(), PRUNE_EVERY_MS).unref();

  // Write any queued log entries before exiting.
  const shutdown = (signal: string) => {
    logEvent('system.stop', { signal });
    server.close();
    void flushLogs()
      .then(() => pool.end())
      .finally(() => process.exit(0));
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
