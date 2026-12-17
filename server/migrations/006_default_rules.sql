-- Rules copied to every new account. Admins edit them on the Admin > Default rules page.
CREATE TABLE default_rules (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  priority    INTEGER NOT NULL DEFAULT 0,
  enabled     BOOLEAN NOT NULL DEFAULT FALSE,
  graph       JSONB NOT NULL DEFAULT '{"nodes": [], "edges": []}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Start with the example rules that used to be built in.
INSERT INTO default_rules (name, priority, enabled, graph) VALUES
  ('Cold day: warm shirt', 0, FALSE, '{"nodes":[{"id":"weather","type":"weather","position":{"x":0,"y":0},"data":{}},{"id":"cold","type":"compare","position":{"x":260,"y":0},"data":{"op":"lt","b":40}},{"id":"search","type":"clothingSearch","position":{"x":0,"y":220},"data":{"itemType":"shirt"}},{"id":"warm","type":"filter","position":{"x":260,"y":200},"data":{"property":"warmth","op":"gte","value":4}},{"id":"pick","type":"pickRandom","position":{"x":540,"y":220},"data":{}},{"id":"wear","type":"wearThis","position":{"x":780,"y":100},"data":{}}],"edges":[{"id":"e1","source":"weather","sourceHandle":"low","target":"cold","targetHandle":"a"},{"id":"e2","source":"search","sourceHandle":"items","target":"warm","targetHandle":"items"},{"id":"e3","source":"warm","sourceHandle":"items","target":"pick","targetHandle":"items"},{"id":"e4","source":"pick","sourceHandle":"item","target":"wear","targetHandle":"item"},{"id":"e5","source":"cold","sourceHandle":"result","target":"wear","targetHandle":"when"}]}'),
  ('Rain: wear a jacket', 1, FALSE, '{"nodes":[{"id":"weather","type":"weather","position":{"x":0,"y":0},"data":{}},{"id":"rainy","type":"compare","position":{"x":260,"y":0},"data":{"op":"gte","b":50}},{"id":"search","type":"clothingSearch","position":{"x":0,"y":220},"data":{"itemType":"jacket"}},{"id":"pick","type":"pickRandom","position":{"x":280,"y":220},"data":{}},{"id":"wear","type":"wearThis","position":{"x":540,"y":100},"data":{}}],"edges":[{"id":"e1","source":"weather","sourceHandle":"precip","target":"rainy","targetHandle":"a"},{"id":"e2","source":"search","sourceHandle":"items","target":"pick","targetHandle":"items"},{"id":"e3","source":"pick","sourceHandle":"item","target":"wear","targetHandle":"item"},{"id":"e4","source":"rainy","sourceHandle":"result","target":"wear","targetHandle":"when"}]}');
