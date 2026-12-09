import fs from 'node:fs/promises';
import { createApp } from './app.js';
import { config } from './config.js';
import { runMigrations } from './db/migrate.js';

async function main() {
  await fs.mkdir(config.uploadDir, { recursive: true });
  if (config.migrateOnStart) await runMigrations();
  createApp().listen(config.port, () => {
    console.log(`Outfit Planner API listening on http://localhost:${config.port}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
