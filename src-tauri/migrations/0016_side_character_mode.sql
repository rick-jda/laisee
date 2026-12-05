-- Side Character Mode: a short version of a character, sent when they're a
-- side character rather than the main one. side_basis fingerprints the name
-- and text it was written from, so a later edit to the card is noticed.
-- A Form's own side version lives in the forms JSON with the rest of the Form.
ALTER TABLE characters ADD COLUMN side_description TEXT NOT NULL DEFAULT '';
ALTER TABLE characters ADD COLUMN side_basis TEXT NOT NULL DEFAULT '';
