-- The chronicle: a short log of what changed in each story, recalled when it scrolls out of view.

CREATE TABLE chronicle_entries (
  id         TEXT PRIMARY KEY,
  story_id   TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  turn       INTEGER NOT NULL,
  summary    TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'event',
  card_ids   TEXT NOT NULL DEFAULT '[]',
  keywords   TEXT NOT NULL DEFAULT '[]',
  importance INTEGER NOT NULL DEFAULT 1,
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX chronicle_by_story ON chronicle_entries (story_id, turn);

-- Cards the model drafted from a <<term>> the story hadn't mentioned yet, for the player to check.
ALTER TABLE narrative_cards ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0;
