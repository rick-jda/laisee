-- Extra portraits for a character, one per named expression ("smug", "angry"),
-- as a JSON list of { name, image } where image is a data: URL. The model picks
-- one by name with each reply; the main avatar stays the default.
ALTER TABLE characters ADD COLUMN expressions TEXT NOT NULL DEFAULT '[]';
