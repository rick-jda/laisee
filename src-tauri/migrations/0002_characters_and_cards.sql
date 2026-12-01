-- Characters, personas and narrative cards, and the links that tie them to stories.

CREATE TABLE characters (
  id                        TEXT PRIMARY KEY,
  name                      TEXT NOT NULL,
  description               TEXT NOT NULL DEFAULT '',
  personality               TEXT NOT NULL DEFAULT '',
  scenario                  TEXT NOT NULL DEFAULT '',
  first_message             TEXT NOT NULL DEFAULT '',
  alternate_greetings       TEXT NOT NULL DEFAULT '[]',
  example_dialogue          TEXT NOT NULL DEFAULT '',
  system_prompt             TEXT NOT NULL DEFAULT '',
  post_history_instructions TEXT NOT NULL DEFAULT '',
  creator_notes             TEXT NOT NULL DEFAULT '',
  creator                   TEXT NOT NULL DEFAULT '',
  character_version         TEXT NOT NULL DEFAULT '',
  tags                      TEXT NOT NULL DEFAULT '[]',
  avatar                    TEXT NOT NULL DEFAULT '',
  -- The imported card's original data, so export keeps fields LMRP doesn't edit.
  source_data               TEXT NOT NULL DEFAULT '{}',
  created_at                INTEGER NOT NULL,
  updated_at                INTEGER NOT NULL
);

CREATE TABLE personas (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);

CREATE TABLE narrative_cards (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL CHECK (type IN ('premise', 'location', 'lore', 'npc', 'item', 'rule', 'custom')),
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  activation TEXT NOT NULL CHECK (activation IN ('always', 'keyword', 'current', 'off')),
  keywords   TEXT NOT NULL DEFAULT '[]',
  priority   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Cards that came with a character (its lorebook); new stories with that character get them.
CREATE TABLE character_cards (
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  card_id      TEXT NOT NULL REFERENCES narrative_cards(id) ON DELETE CASCADE,
  PRIMARY KEY (character_id, card_id)
);

CREATE TABLE story_cards (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  card_id  TEXT NOT NULL REFERENCES narrative_cards(id) ON DELETE CASCADE,
  PRIMARY KEY (story_id, card_id)
);

ALTER TABLE stories ADD COLUMN character_id TEXT REFERENCES characters(id) ON DELETE SET NULL;
ALTER TABLE stories ADD COLUMN persona_id TEXT REFERENCES personas(id) ON DELETE SET NULL;
ALTER TABLE stories ADD COLUMN current_location_id TEXT REFERENCES narrative_cards(id) ON DELETE SET NULL;
ALTER TABLE stories ADD COLUMN author_note TEXT NOT NULL DEFAULT '';
