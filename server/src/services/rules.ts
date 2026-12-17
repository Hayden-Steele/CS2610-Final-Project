import type { Queryable } from '../db/pool.js';

/** Copies the default rules (set by an admin) into a user's account, after any rules they already have. */
export async function copyDefaultRules(db: Queryable, userId: number) {
  await db.query(
    `INSERT INTO rules (user_id, name, description, priority, enabled, graph)
     SELECT $1, name, description, priority, enabled, graph FROM default_rules ORDER BY priority, id`,
    [userId],
  );
}
