-- One Characters type: personas and NPC cards become characters, and each
-- story says who is in it. The data itself is moved by the app on first
-- launch (Repo.unifyCharacters), which also moves saved moods and Forms over;
-- this only makes room for it.

-- Side characters in a story: a character, sent with their Side Character
-- Mode text when their name comes up (keyword), on every reply (always), or
-- not at all for now (off). keywords are extra words that bring them in, as
-- well as their name.
CREATE TABLE story_cast (
  story_id     TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'side' CHECK (role IN ('main', 'side')),
  activation   TEXT NOT NULL DEFAULT 'keyword' CHECK (activation IN ('always', 'keyword', 'off')),
  keywords     TEXT NOT NULL DEFAULT '[]',
  priority     INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (story_id, character_id)
);

-- The character the player plays in the story, replacing persona_id (which
-- is kept, unused, with the old personas table, until a later version).
ALTER TABLE stories ADD COLUMN player_id TEXT REFERENCES characters(id) ON DELETE SET NULL;

-- NPC cards as they were before they became characters, kept as a backup.
CREATE TABLE npc_cards_before_characters AS SELECT * FROM narrative_cards WHERE 0;
ALTER TABLE npc_cards_before_characters ADD COLUMN story_ids TEXT NOT NULL DEFAULT '[]';
