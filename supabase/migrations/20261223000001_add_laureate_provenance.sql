-- Store curated work titles when no Book exists yet, and track data provenance
-- so Wikidata syncs never overwrite human-curated laureate entries.
ALTER TABLE "Laureate"
  ADD COLUMN IF NOT EXISTS "workTitle" TEXT,
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'wikidata'
    CHECK ("source" IN ('wikidata', 'curated', 'wikipedia'));

COMMENT ON COLUMN "Laureate"."workTitle" IS 'Title of the awarded work when no Book row is linked yet';
COMMENT ON COLUMN "Laureate"."source" IS 'Origin of the laureate entry: wikidata, curated, or wikipedia';
