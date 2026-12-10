-- Location title cards (see core/titleCards.ts): a location's own choices for
-- the card shown when the story travels there, as JSON ({"description":true,
-- "style":"fantasy"}). Empty means the defaults: no description, the app's style.
ALTER TABLE narrative_cards ADD COLUMN title_card TEXT NOT NULL DEFAULT '';
