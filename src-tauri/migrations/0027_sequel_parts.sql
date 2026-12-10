-- A sequel's own cards (see core/sequel.ts): "recap" (its "Previously on…"
-- opening), "relationships" (the relationship ledger) or "threads" (open
-- threads), written from the story it continues. Empty for every other card.
ALTER TABLE narrative_cards ADD COLUMN sequel_part TEXT NOT NULL DEFAULT '';
