-- Sprites: full-body pictures for the Visual Novel view. Like portraits and
-- expressions: sprite is the main one as a data: URL (or empty), sprites a JSON
-- list of { name, image, also? } picked by the same keywords as expressions.
ALTER TABLE characters ADD COLUMN sprite TEXT NOT NULL DEFAULT '';
ALTER TABLE characters ADD COLUMN sprites TEXT NOT NULL DEFAULT '[]';
ALTER TABLE personas ADD COLUMN sprite TEXT NOT NULL DEFAULT '';
ALTER TABLE personas ADD COLUMN sprites TEXT NOT NULL DEFAULT '[]';
ALTER TABLE narrative_cards ADD COLUMN sprite TEXT NOT NULL DEFAULT '';
ALTER TABLE narrative_cards ADD COLUMN sprites TEXT NOT NULL DEFAULT '[]';
