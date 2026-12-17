-- The "Right now" sheet: short notes on the scene as it stands (time, who's
-- here, where the important things are, lasting states, the goal, the
-- tension), rewritten by the chronicle pass. Each one is tied to the reply
-- version it was written after, like chronicle entries, so rerolls, swipes and
-- branches keep their own. Lines are JSON: {"time": "...", "here": "...", ...}.
-- Lines the player pins are a per-story setting, not stored here.
CREATE TABLE scene_sheets (
  id         TEXT PRIMARY KEY,
  story_id   TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  message_id TEXT,
  swipe      INTEGER,
  turn       INTEGER NOT NULL,
  lines      TEXT NOT NULL DEFAULT '{}',
  changed    TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE INDEX scene_sheets_by_story ON scene_sheets (story_id);
CREATE INDEX scene_sheets_by_message ON scene_sheets (message_id, swipe);
