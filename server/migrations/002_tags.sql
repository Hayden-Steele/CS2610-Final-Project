-- Clothing tags (e.g. "work"), many-to-many with items.
CREATE TABLE tags (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT '#6366f1' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tags_user_name_idx ON tags (user_id, lower(name));

CREATE TABLE item_tags (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, tag_id)
);
CREATE INDEX item_tags_tag_idx ON item_tags (tag_id);

-- Day tags (e.g. "work day"). weekdays holds the days it repeats on (0 = Sunday).
CREATE TABLE day_tags (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT '#0ea5e9' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  weekdays   SMALLINT[] NOT NULL DEFAULT '{}' CHECK (weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::SMALLINT[]),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX day_tags_user_name_idx ON day_tags (user_id, lower(name));

-- Per-date exceptions to the weekly schedule: applied = TRUE adds the tag on that date,
-- applied = FALSE removes it (e.g. a holiday on a work day).
CREATE TABLE day_tag_dates (
  tag_id  INTEGER NOT NULL REFERENCES day_tags(id) ON DELETE CASCADE,
  date    DATE NOT NULL,
  applied BOOLEAN NOT NULL,
  PRIMARY KEY (tag_id, date)
);
