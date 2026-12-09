ALTER TABLE users
  ADD COLUMN is_admin      BOOLEAN NOT NULL DEFAULT FALSE,
  -- Bumped to sign a user out everywhere (password reset).
  ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN last_login_at TIMESTAMPTZ;

-- On an existing database, the first account becomes the admin.
UPDATE users SET is_admin = TRUE
 WHERE id = (SELECT min(id) FROM users) AND NOT EXISTS (SELECT 1 FROM users WHERE is_admin);

-- Size of each uploaded photo, for per-user storage totals.
ALTER TABLE items ADD COLUMN image_bytes INTEGER;

-- One row per API request (and some system events). user_id has no foreign key on
-- purpose: history is kept after a user is deleted, and log writes never fail on it.
CREATE TABLE activity_logs (
  id          BIGSERIAL PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id     INTEGER,
  user_email  TEXT,
  ip          TEXT,
  method      TEXT,
  path        TEXT,
  status      SMALLINT,
  duration_ms INTEGER,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  details     JSONB,
  user_agent  TEXT
);
CREATE INDEX activity_logs_created_idx ON activity_logs (created_at DESC);
CREATE INDEX activity_logs_user_idx ON activity_logs (user_id, id DESC);
CREATE INDEX activity_logs_action_idx ON activity_logs (action, id DESC);
CREATE INDEX activity_logs_ip_idx ON activity_logs (ip);
