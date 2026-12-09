-- Point of view (see core/pov.ts): how the story refers to its Main
-- character, 'first' ("I") or 'third'. Third matches how stories were told before.
ALTER TABLE stories ADD COLUMN main_pov TEXT NOT NULL DEFAULT 'third';
