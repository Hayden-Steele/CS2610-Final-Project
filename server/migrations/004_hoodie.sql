-- Adds "hoodie" as a clothing type.
ALTER TABLE items DROP CONSTRAINT items_type_check;
ALTER TABLE items ADD CONSTRAINT items_type_check CHECK (type IN ('shirt', 'hoodie', 'pants', 'jacket', 'coat'));
