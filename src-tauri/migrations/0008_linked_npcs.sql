-- NPC cards made from a character card or persona ("Attach" in a story's Cards pane).
-- link is a JSON { kind, id, basis } naming the card it follows, or empty for an
-- ordinary card; basis fingerprints the source text the content was made from, so
-- a change to the source is noticed. avatar and expressions are an NPC's own
-- portrait, kept when a linked NPC is made into a separate copy.
ALTER TABLE narrative_cards ADD COLUMN link TEXT NOT NULL DEFAULT '';
ALTER TABLE narrative_cards ADD COLUMN avatar TEXT NOT NULL DEFAULT '';
ALTER TABLE narrative_cards ADD COLUMN expressions TEXT NOT NULL DEFAULT '[]';
