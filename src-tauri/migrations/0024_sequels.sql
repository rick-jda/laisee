-- Sequels (see core/sequel.ts): a story made to continue another one names
-- it here, so the sequel can link back to its prequel.
ALTER TABLE stories ADD COLUMN prequel_id TEXT REFERENCES stories(id) ON DELETE SET NULL;
