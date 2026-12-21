-- Random Event cards (see src/core/randomEvents.ts): a new narrative card
-- type with its chance, the locations it may happen at, who it involves and
-- whether it can repeat. Which reply each event happened with is kept in
-- stories.plot, so no story column is needed.
--
-- As in 0028, narrative_cards is rebuilt for the new type, and the tables
-- whose foreign keys point at it are put aside first and put back after.

CREATE TABLE narrative_cards_new (
  id               TEXT PRIMARY KEY,
  type             TEXT NOT NULL CHECK (type IN ('genre', 'premise', 'arc', 'trope', 'event', 'location', 'lore', 'npc', 'item', 'rule', 'custom')),
  title            TEXT NOT NULL,
  content          TEXT NOT NULL DEFAULT '',
  activation       TEXT NOT NULL CHECK (activation IN ('always', 'keyword', 'current', 'off')),
  keywords         TEXT NOT NULL DEFAULT '[]',
  priority         INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  is_draft         INTEGER NOT NULL DEFAULT 0,
  link             TEXT NOT NULL DEFAULT '',
  avatar           TEXT NOT NULL DEFAULT '',
  expressions      TEXT NOT NULL DEFAULT '[]',
  sprite           TEXT NOT NULL DEFAULT '',
  sprites          TEXT NOT NULL DEFAULT '[]',
  light            TEXT NOT NULL DEFAULT '',
  sprite_frame     TEXT NOT NULL DEFAULT '',
  shots            TEXT NOT NULL DEFAULT '[]',
  campaign_details TEXT NOT NULL DEFAULT '',
  title_card       TEXT NOT NULL DEFAULT '',
  sequel_part      TEXT NOT NULL DEFAULT '',
  -- An arc's beats, in order: [{"id","text"}].
  beats            TEXT NOT NULL DEFAULT '[]',
  -- A trope's targets: [{"id","beat"?}]; none is a light touch.
  targets          TEXT NOT NULL DEFAULT '[]',
  -- A trope whose progress the chronicle keeps a note on.
  track            INTEGER NOT NULL DEFAULT 0,
  -- A Random Event's settings: {"chance","locations","involved","repeatable"}.
  event            TEXT NOT NULL DEFAULT ''
);

INSERT INTO narrative_cards_new
  (id, type, title, content, activation, keywords, priority, created_at, updated_at,
   is_draft, link, avatar, expressions, sprite, sprites, light, sprite_frame, shots,
   campaign_details, title_card, sequel_part, beats, targets, track)
SELECT id, type, title, content, activation, keywords, priority, created_at, updated_at,
   is_draft, link, avatar, expressions, sprite, sprites, light, sprite_frame, shots,
   campaign_details, title_card, sequel_part, beats, targets, track
FROM narrative_cards;

CREATE TABLE keep_story_cards AS SELECT story_id, card_id FROM story_cards;
CREATE TABLE keep_character_cards AS SELECT character_id, card_id FROM character_cards;
CREATE TABLE keep_places AS SELECT id, current_location_id, current_genre_id FROM stories
  WHERE current_location_id IS NOT NULL OR current_genre_id IS NOT NULL;

DROP TABLE narrative_cards;
ALTER TABLE narrative_cards_new RENAME TO narrative_cards;

INSERT OR IGNORE INTO story_cards (story_id, card_id) SELECT story_id, card_id FROM keep_story_cards;
INSERT OR IGNORE INTO character_cards (character_id, card_id) SELECT character_id, card_id FROM keep_character_cards;
UPDATE stories
SET current_location_id = (SELECT k.current_location_id FROM keep_places k WHERE k.id = stories.id),
    current_genre_id = (SELECT k.current_genre_id FROM keep_places k WHERE k.id = stories.id)
WHERE id IN (SELECT id FROM keep_places);

DROP TABLE keep_story_cards;
DROP TABLE keep_character_cards;
DROP TABLE keep_places;
