-- Chronicle upkeep.
--
-- An entry remembers which version (swipe) of its reply it came from, so
-- swiping back to an older version brings that version's entries back.
-- Entries from before this have none and count for every version.
ALTER TABLE chronicle_entries ADD COLUMN swipe INTEGER;
-- The older entry a newer one makes out of date ("Mira recovered" over
-- "Mira was wounded"). The older one stops being recalled on branches that
-- hold the newer one.
ALTER TABLE chronicle_entries ADD COLUMN replaces TEXT;

-- Which reply versions the chronicle has read, so a pass can catch up on any
-- it missed (every-N settings, failed passes, finished cut-off replies).
CREATE TABLE chronicle_reads (
  story_id   TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  swipe      INTEGER NOT NULL,
  PRIMARY KEY (message_id, swipe)
);

-- Replies written before this count as read, as they were by the old passes.
INSERT OR IGNORE INTO chronicle_reads (story_id, message_id, swipe)
  SELECT m.story_id, m.id, CAST(j.key AS INTEGER) FROM messages m, json_each(m.swipes) j WHERE m.role = 'assistant';

-- A short running recap of the story, condensed from older entries and sent
-- every turn. Tied to the reply of the newest entry it covers, so each branch
-- uses its own.
CREATE TABLE chronicle_recaps (
  id         TEXT PRIMARY KEY,
  story_id   TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  message_id TEXT,
  swipe      INTEGER,
  upto_turn  INTEGER NOT NULL,
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX chronicle_recaps_by_story ON chronicle_recaps (story_id);
