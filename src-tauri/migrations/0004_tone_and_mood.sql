-- The player's tone for the scene ('' is Auto) and the moods they set, as a JSON
-- object keyed by character or NPC card id. Both feed one line each into the prompt.
ALTER TABLE stories ADD COLUMN tone TEXT NOT NULL DEFAULT '';
ALTER TABLE stories ADD COLUMN moods TEXT NOT NULL DEFAULT '{}';
