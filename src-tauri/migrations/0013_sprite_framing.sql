-- Sprite framing: how a main sprite stands on the Visual Novel stage (size,
-- distance, position and crop), as JSON (see core/framing.ts), or empty for
-- none. Each sprite variant keeps its own inside the sprites JSON, and a Form's
-- inside the forms JSON, so they need no column.
ALTER TABLE characters ADD COLUMN sprite_frame TEXT NOT NULL DEFAULT '';
ALTER TABLE personas ADD COLUMN sprite_frame TEXT NOT NULL DEFAULT '';
ALTER TABLE narrative_cards ADD COLUMN sprite_frame TEXT NOT NULL DEFAULT '';
