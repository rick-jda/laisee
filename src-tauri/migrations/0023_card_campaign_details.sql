-- Campaign-Specific Details on every narrative card, not only characters (see
-- core/campaignDetails.ts): [{ id, campaigns: [ids], text }] as JSON. Sent
-- after the card's own text in the stories whose campaign ID an entry names,
-- so a sequel can change a place, item or faction without touching the card.
ALTER TABLE narrative_cards ADD COLUMN campaign_details TEXT NOT NULL DEFAULT '';
