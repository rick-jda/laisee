-- The app was renamed from LMRP to LAISEE. The built-in Narrator and the
-- starter character name the app as their creator; bring them up to date.
UPDATE characters
SET creator       = 'LAISEE',
    creator_notes = REPLACE(creator_notes, 'LMRP', 'LAISEE')
WHERE creator = 'LMRP';
