-- Indexes for lookups that ran as full scans: deleting a swipe or a message,
-- deleting a card, finding a story's sequels, and listing chronicle reads.
CREATE INDEX IF NOT EXISTS chronicle_entries_by_message ON chronicle_entries(message_id, swipe);
CREATE INDEX IF NOT EXISTS chronicle_recaps_by_message ON chronicle_recaps(message_id, swipe);
CREATE INDEX IF NOT EXISTS chronicle_reads_by_story ON chronicle_reads(story_id);
CREATE INDEX IF NOT EXISTS messages_by_parent ON messages(parent_id);
CREATE INDEX IF NOT EXISTS character_cards_by_card ON character_cards(card_id);
CREATE INDEX IF NOT EXISTS story_cards_by_card ON story_cards(card_id);
CREATE INDEX IF NOT EXISTS story_cast_by_character ON story_cast(character_id);
CREATE INDEX IF NOT EXISTS stories_by_prequel ON stories(prequel_id);

-- The NPC backup made in 0017 was created without a key, so a re-run after a
-- crash could add a second row for a card. Keep the first and make id unique.
DELETE FROM npc_cards_before_characters
  WHERE rowid NOT IN (SELECT MIN(rowid) FROM npc_cards_before_characters GROUP BY id);
CREATE UNIQUE INDEX IF NOT EXISTS npc_cards_before_characters_by_id ON npc_cards_before_characters(id);
