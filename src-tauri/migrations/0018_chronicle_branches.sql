-- Branching chats: a chronicle entry belongs to the reply it was written
-- from, so a branch only recalls what happened on it. Entries written before
-- branching existed are tied to the message at their turn in the one line
-- the story had then.
ALTER TABLE chronicle_entries ADD COLUMN message_id TEXT;

UPDATE chronicle_entries SET message_id = (
  SELECT r.id FROM (
    SELECT id, story_id, ROW_NUMBER() OVER (PARTITION BY story_id ORDER BY created_at, rowid) AS n FROM messages
  ) r
  WHERE r.story_id = chronicle_entries.story_id AND r.n = chronicle_entries.turn
);
