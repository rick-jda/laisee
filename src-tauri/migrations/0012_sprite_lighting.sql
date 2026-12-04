-- Sprite lighting: how a location's light falls on the characters in the
-- Visual Novel view, as { brightness, warmth } JSON for the location's main
-- image (see core/lighting.ts). Each variant keeps its own inside the
-- expressions JSON, so it needs no column.
ALTER TABLE narrative_cards ADD COLUMN light TEXT NOT NULL DEFAULT '';
