/**
 * Wipes the database and uploaded photos, then re-runs every migration.
 *   npm run reset            (asks for confirmation)
 *   npm run reset -- --yes   (no prompt)
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { config } from '../config.js';
import { runMigrations } from './migrate.js';
import { pool } from './pool.js';

async function confirm(): Promise<boolean> {
  if (process.argv.includes('--yes') || process.argv.includes('-y')) return true;
  if (!process.stdin.isTTY) {
    console.error('Refusing to reset without confirmation. Re-run with --yes.');
    return false;
  }
  const where = config.databaseUrl.replace(/\/\/[^@]*@/, '//***@');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`This deletes ALL data in ${where} and all uploaded photos.\nType "reset" to continue: `);
  rl.close();
  return answer.trim() === 'reset';
}

async function main() {
  if (!(await confirm())) {
    console.log('Cancelled.');
    process.exitCode = 1;
    return;
  }

  const { rows } = await pool.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  if (rows.length) {
    await pool.query(`DROP TABLE ${rows.map((r) => `"${r.tablename}"`).join(', ')} CASCADE`);
  }
  console.log(`Dropped ${rows.length} tables.`);

  const files = await fs.readdir(config.uploadDir).catch(() => [] as string[]);
  await Promise.all(files.map((f) => fs.rm(path.join(config.uploadDir, f), { recursive: true, force: true })));
  console.log(`Removed ${files.length} uploaded files.`);

  await runMigrations();
  await pool.query("INSERT INTO activity_logs (action, details) VALUES ('system.db_reset', $1)", [
    JSON.stringify({ tablesDropped: rows.length, uploadsRemoved: files.length }),
  ]);
  console.log('Database reset. The next account created becomes the admin.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
