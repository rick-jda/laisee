-- Core Sprites: fixed poses (Ready, Action, Attack, Defend, Injured, Defeated,
-- Dying) beside the main sprite, which is the Neutral pose, as JSON keyed by
-- pose (see core/coreSprites.ts), or empty for none. A Form keeps its own
-- inside the forms JSON, so it needs no column. Personas and NPC cards are
-- Characters now, so only the characters table gets one.
ALTER TABLE characters ADD COLUMN core_sprites TEXT NOT NULL DEFAULT '';
