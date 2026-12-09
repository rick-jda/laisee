-- Campaign IDs and Campaign-Specific Details (see core/campaignDetails.ts).
-- Every story gets a short readable ID, unique across stories; the app fills
-- it in for stories made before this from their titles. A character keeps its
-- campaign-specific entries as JSON: [{ id, campaigns: [ids], text }].
ALTER TABLE stories ADD COLUMN campaign_id TEXT NOT NULL DEFAULT '';
ALTER TABLE characters ADD COLUMN campaign_details TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX stories_campaign_id ON stories (campaign_id) WHERE campaign_id <> '';
