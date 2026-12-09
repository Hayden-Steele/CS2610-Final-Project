import { runMigrations } from './migrate.js';
import { pool } from './pool.js';

runMigrations()
  .then(() => console.log('Migrations up to date.'))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
