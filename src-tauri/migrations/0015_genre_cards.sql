-- Genre cards: a new narrative card type, and each story's current genre.
--
-- SQLite can't change a CHECK constraint in place, so narrative_cards is
-- rebuilt with 'genre' added to its types. Dropping the old table would empty
-- story_cards and character_cards and clear every story's current location
-- through their foreign keys, so those links are put aside first and put back
-- once the new table has the old one's name.

CREATE TABLE narrative_cards_new (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL CHECK (type IN ('genre', 'premise', 'location', 'lore', 'npc', 'item', 'rule', 'custom')),
  title        TEXT NOT NULL,
  content      TEXT NOT NULL DEFAULT '',
  activation   TEXT NOT NULL CHECK (activation IN ('always', 'keyword', 'current', 'off')),
  keywords     TEXT NOT NULL DEFAULT '[]',
  priority     INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  is_draft     INTEGER NOT NULL DEFAULT 0,
  link         TEXT NOT NULL DEFAULT '',
  avatar       TEXT NOT NULL DEFAULT '',
  expressions  TEXT NOT NULL DEFAULT '[]',
  sprite       TEXT NOT NULL DEFAULT '',
  sprites      TEXT NOT NULL DEFAULT '[]',
  light        TEXT NOT NULL DEFAULT '',
  sprite_frame TEXT NOT NULL DEFAULT '',
  shots        TEXT NOT NULL DEFAULT '[]'
);

INSERT INTO narrative_cards_new
  (id, type, title, content, activation, keywords, priority, created_at, updated_at,
   is_draft, link, avatar, expressions, sprite, sprites, light, sprite_frame, shots)
SELECT id, type, title, content, activation, keywords, priority, created_at, updated_at,
   is_draft, link, avatar, expressions, sprite, sprites, light, sprite_frame, shots
FROM narrative_cards;

CREATE TABLE keep_story_cards AS SELECT story_id, card_id FROM story_cards;
CREATE TABLE keep_character_cards AS SELECT character_id, card_id FROM character_cards;
CREATE TABLE keep_locations AS SELECT id, current_location_id FROM stories WHERE current_location_id IS NOT NULL;

DROP TABLE narrative_cards;
ALTER TABLE narrative_cards_new RENAME TO narrative_cards;

INSERT OR IGNORE INTO story_cards (story_id, card_id) SELECT story_id, card_id FROM keep_story_cards;
INSERT OR IGNORE INTO character_cards (character_id, card_id) SELECT character_id, card_id FROM keep_character_cards;
UPDATE stories
SET current_location_id = (SELECT k.current_location_id FROM keep_locations k WHERE k.id = stories.id)
WHERE id IN (SELECT id FROM keep_locations);

DROP TABLE keep_story_cards;
DROP TABLE keep_character_cards;
DROP TABLE keep_locations;

-- The story's current genre card, sent with every reply; NULL is none.
ALTER TABLE stories ADD COLUMN current_genre_id TEXT REFERENCES narrative_cards(id) ON DELETE SET NULL;
