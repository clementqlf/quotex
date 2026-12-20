-- Remove any duplicate laureates before adding the unique constraint
DELETE FROM "Laureate" a
USING "Laureate" b
WHERE a."id" > b."id"
  AND a."prizeId" = b."prizeId"
  AND a."year" = b."year"
  AND a."authorId" = b."authorId";

-- Add unique constraint required by sync-prizes ON CONFLICT ("prizeId", year, "authorId")
DO $$
BEGIN
  IF to_regclass('public."Laureate_prizeId_year_authorId_key"') IS NULL THEN
    ALTER TABLE "Laureate"
    ADD CONSTRAINT "Laureate_prizeId_year_authorId_key"
    UNIQUE ("prizeId", "year", "authorId");
  END IF;
END $$;
