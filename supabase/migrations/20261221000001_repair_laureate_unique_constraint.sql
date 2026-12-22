DELETE FROM public."Laureate" a
USING public."Laureate" b
WHERE a."id" > b."id"
  AND a."prizeId" = b."prizeId"
  AND a."year" = b."year"
  AND a."authorId" = b."authorId";

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public."Laureate"'::regclass
      AND contype = 'u'
      AND conkey = ARRAY[
        (
          SELECT attnum
          FROM pg_attribute
          WHERE attrelid = 'public."Laureate"'::regclass
            AND attname = 'prizeId'
            AND NOT attisdropped
        ),
        (
          SELECT attnum
          FROM pg_attribute
          WHERE attrelid = 'public."Laureate"'::regclass
            AND attname = 'year'
            AND NOT attisdropped
        ),
        (
          SELECT attnum
          FROM pg_attribute
          WHERE attrelid = 'public."Laureate"'::regclass
            AND attname = 'authorId'
            AND NOT attisdropped
        )
      ]::smallint[]
  ) THEN
    ALTER TABLE public."Laureate"
      ADD CONSTRAINT "Laureate_prizeId_year_authorId_repair_key"
      UNIQUE ("prizeId", year, "authorId");
  END IF;
END $$;
