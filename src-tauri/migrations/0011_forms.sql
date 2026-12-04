-- Forms: other looks or selves of a character (a disguise, a transformation).
-- characters.forms holds { pronouns?, forms?: [...] } as JSON (see core/forms.ts);
-- stories.forms the player's pick per character or NPC card id (missing is Auto).
ALTER TABLE characters ADD COLUMN forms TEXT NOT NULL DEFAULT '{}';
ALTER TABLE stories ADD COLUMN forms TEXT NOT NULL DEFAULT '{}';
