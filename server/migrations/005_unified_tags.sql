-- One tag system: any tag can label clothing and/or mark days (weekly repeat + per-date exceptions).

ALTER TABLE tags
  ADD COLUMN weekdays SMALLINT[] NOT NULL DEFAULT '{}' CHECK (weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::SMALLINT[]);

-- Map each old day tag to the tag that replaces it.
CREATE TEMP TABLE day_tag_map (old_id INTEGER PRIMARY KEY, new_id INTEGER NOT NULL) ON COMMIT DROP;

-- Day tags with the same name as an existing clothing tag are merged into it.
INSERT INTO day_tag_map (old_id, new_id)
SELECT d.id, t.id
  FROM day_tags d JOIN tags t ON t.user_id = d.user_id AND lower(t.name) = lower(d.name);

UPDATE tags t
   SET weekdays = ARRAY(SELECT DISTINCT unnest(t.weekdays || d.weekdays) ORDER BY 1)
  FROM day_tag_map m JOIN day_tags d ON d.id = m.old_id
 WHERE t.id = m.new_id;

-- The rest become new tags.
INSERT INTO tags (user_id, name, color, weekdays, created_at)
SELECT d.user_id, d.name, d.color, d.weekdays, d.created_at
  FROM day_tags d
 WHERE NOT EXISTS (SELECT 1 FROM day_tag_map m WHERE m.old_id = d.id);

INSERT INTO day_tag_map (old_id, new_id)
SELECT d.id, t.id
  FROM day_tags d JOIN tags t ON t.user_id = d.user_id AND t.name = d.name
 WHERE NOT EXISTS (SELECT 1 FROM day_tag_map m WHERE m.old_id = d.id);

-- Per-date exceptions now hang off tags.
CREATE TABLE tag_dates (
  tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  date    DATE NOT NULL,
  applied BOOLEAN NOT NULL,
  PRIMARY KEY (tag_id, date)
);
INSERT INTO tag_dates (tag_id, date, applied)
SELECT m.new_id, dd.date, dd.applied
  FROM day_tag_dates dd JOIN day_tag_map m ON m.old_id = dd.tag_id
ON CONFLICT (tag_id, date) DO NOTHING;

-- Saved rules: "Day Has Tag" nodes stored old day-tag ids; point them at the new tag ids.
UPDATE rules r
   SET graph = jsonb_set(r.graph, '{nodes}', COALESCE((
     SELECT jsonb_agg(
              CASE WHEN n->>'type' = 'dayHasTag' AND m.new_id IS NOT NULL
                   THEN jsonb_set(n, '{data,tag}', to_jsonb(m.new_id))
                   ELSE n END
              ORDER BY e.ord)
       FROM jsonb_array_elements(r.graph->'nodes') WITH ORDINALITY AS e(n, ord)
       LEFT JOIN day_tag_map m
              ON n->>'type' = 'dayHasTag'
             AND jsonb_typeof(n->'data'->'tag') = 'number'
             AND m.old_id = (n->'data'->>'tag')::INTEGER
   ), '[]'::jsonb))
 WHERE r.graph->'nodes' @> '[{"type": "dayHasTag"}]';

DROP TABLE day_tag_dates;
DROP TABLE day_tags;
