-- A note on each rule, shown with it in the rules list.
ALTER TABLE rules ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE default_rules ADD COLUMN description TEXT NOT NULL DEFAULT '';
