-- A portrait and expressions for the player's personas, like a character's:
-- avatar is a data: URL (or empty), expressions a JSON list of { name, image }.
ALTER TABLE personas ADD COLUMN avatar TEXT NOT NULL DEFAULT '';
ALTER TABLE personas ADD COLUMN expressions TEXT NOT NULL DEFAULT '[]';
