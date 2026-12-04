-- Dynamic Shots: cut-in pictures for the Visual Novel view, fired by keywords,
-- on any card. A JSON list of { id, name, image, keywords, cooldown?, focus? }
-- (see core/dynamicShots.ts).
ALTER TABLE characters ADD COLUMN shots TEXT NOT NULL DEFAULT '[]';
ALTER TABLE personas ADD COLUMN shots TEXT NOT NULL DEFAULT '[]';
ALTER TABLE narrative_cards ADD COLUMN shots TEXT NOT NULL DEFAULT '[]';
