-- LMRP schema v1: connection profiles, stories and messages.
-- Characters and narrative cards arrive in a later migration.

CREATE TABLE connection_profiles (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL,
  base_url     TEXT NOT NULL,
  model        TEXT NOT NULL DEFAULT '',
  context_size INTEGER NOT NULL DEFAULT 8192,
  max_tokens   INTEGER NOT NULL DEFAULT 400,
  temperature  REAL NOT NULL DEFAULT 0.8,
  created_at   INTEGER NOT NULL
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE stories (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  system_prompt TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- Each message keeps its alternatives ("swipes") as a JSON array of strings,
-- and a parent so branching can be added later without another migration.
CREATE TABLE messages (
  id           TEXT PRIMARY KEY,
  story_id     TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  parent_id    TEXT REFERENCES messages(id) ON DELETE SET NULL,
  role         TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant')),
  swipes       TEXT NOT NULL DEFAULT '[""]',
  active_swipe INTEGER NOT NULL DEFAULT 0,
  meta         TEXT NOT NULL DEFAULT '{}',
  created_at   INTEGER NOT NULL
);

CREATE INDEX messages_by_story ON messages (story_id, created_at);
