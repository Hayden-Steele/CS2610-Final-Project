CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL DEFAULT '',
  latitude      DOUBLE PRECISION,
  longitude     DOUBLE PRECISION,
  location_name TEXT,
  timezone      TEXT NOT NULL DEFAULT 'America/Denver',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE items (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('shirt', 'pants', 'jacket', 'coat')),
  color       TEXT NOT NULL DEFAULT '#808080' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  warmth      SMALLINT NOT NULL CHECK (warmth BETWEEN 1 AND 5),
  image_path  TEXT,
  wear_limit  INTEGER NOT NULL DEFAULT 1 CHECK (wear_limit >= 1),
  wear_count  INTEGER NOT NULL DEFAULT 0 CHECK (wear_count >= 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX items_user_idx ON items (user_id);

CREATE TABLE rules (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  priority    INTEGER NOT NULL DEFAULT 0,
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  graph       JSONB NOT NULL DEFAULT '{"nodes": [], "edges": []}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX rules_user_priority_idx ON rules (user_id, priority);

CREATE TABLE outfits (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        DATE NOT NULL,
  worn        BOOLEAN NOT NULL DEFAULT FALSE,
  is_override BOOLEAN NOT NULL DEFAULT FALSE,
  warnings    JSONB NOT NULL DEFAULT '[]',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, date)
);

CREATE TABLE outfit_items (
  outfit_id INTEGER NOT NULL REFERENCES outfits(id) ON DELETE CASCADE,
  item_id   INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  reason    TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (outfit_id, item_id)
);
CREATE INDEX outfit_items_item_idx ON outfit_items (item_id);

CREATE TABLE wash_events (
  id        SERIAL PRIMARY KEY,
  item_id   INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  washed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX wash_events_item_idx ON wash_events (item_id, washed_at DESC);

-- Last good NWS forecast per location, used when the API is down.
CREATE TABLE weather_cache (
  location_key  TEXT PRIMARY KEY,
  forecast      JSONB NOT NULL,
  fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
