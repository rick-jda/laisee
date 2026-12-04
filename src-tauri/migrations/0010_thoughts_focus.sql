-- Whose inner thoughts the thoughts box follows in this story, by name ('' is Auto:
-- the story's own character, or whoever acted last in a Narrator story).
ALTER TABLE stories ADD COLUMN thoughts_focus TEXT NOT NULL DEFAULT '';
