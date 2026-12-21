-- Keep the lowest ID for each Inventaire URI and retain data from duplicate rows.
CREATE TEMP TABLE book_uri_merge ON COMMIT DROP AS
SELECT
  id AS book_id,
  MIN(id) OVER (PARTITION BY "inventaireUri") AS canonical_book_id
FROM public."Book"
WHERE "inventaireUri" IS NOT NULL
  AND "inventaireUri" IN (
    SELECT "inventaireUri"
    FROM public."Book"
    WHERE "inventaireUri" IS NOT NULL
    GROUP BY "inventaireUri"
    HAVING COUNT(*) > 1
  );

WITH merged AS (
  SELECT
    m.canonical_book_id,
    (ARRAY_AGG(b.description ORDER BY b.id) FILTER (WHERE b.description IS NOT NULL))[1] AS description,
    (ARRAY_AGG(b.year ORDER BY b.id) FILTER (WHERE b.year IS NOT NULL))[1] AS year,
    (ARRAY_AGG(b.pages ORDER BY b.id) FILTER (WHERE b.pages IS NOT NULL))[1] AS pages,
    (ARRAY_AGG(b.cover ORDER BY b.id) FILTER (WHERE b.cover IS NOT NULL))[1] AS cover,
    (ARRAY_AGG(b.genre ORDER BY b.id) FILTER (WHERE b.genre IS NOT NULL))[1] AS genre,
    (ARRAY_AGG(b.rating ORDER BY b.id) FILTER (WHERE b.rating IS NOT NULL))[1] AS rating,
    (ARRAY_AGG(b."buyLinks" ORDER BY b.id) FILTER (WHERE b."buyLinks" IS NOT NULL))[1] AS buy_links,
    (ARRAY_AGG(b."googleId" ORDER BY b.id) FILTER (WHERE b."googleId" IS NOT NULL))[1] AS google_id,
    (ARRAY_AGG(b."openLibraryId" ORDER BY b.id) FILTER (WHERE b."openLibraryId" IS NOT NULL))[1] AS open_library_id,
    (ARRAY_AGG(b."authorId" ORDER BY b.id) FILTER (WHERE b."authorId" IS NOT NULL))[1] AS author_id,
    BOOL_OR(b."isVerified") AS is_verified,
    BOOL_OR(b."isNotable") AS is_notable,
    (ARRAY_AGG(b."enrichmentSource" ORDER BY b.id) FILTER (WHERE b."enrichmentSource" IS NOT NULL))[1] AS enrichment_source,
    MAX(b."lastEnrichedAt") AS last_enriched_at,
    MAX(b."lastDiscoveredAt") AS last_discovered_at
  FROM public."Book" b
  JOIN pg_temp.book_uri_merge m ON m.book_id = b.id
  GROUP BY m.canonical_book_id
),
metadata_values AS (
  SELECT DISTINCT ON (m.canonical_book_id, source.key)
    m.canonical_book_id,
    source.key,
    source.value
  FROM public."Book" b
  JOIN pg_temp.book_uri_merge m ON m.book_id = b.id
  CROSS JOIN LATERAL jsonb_each(
    CASE
      WHEN jsonb_typeof(b."metadataSources") = 'object' THEN b."metadataSources"
      ELSE '{}'::jsonb
    END
  ) AS source
  ORDER BY m.canonical_book_id, source.key, b.id
),
merged_metadata AS (
  SELECT
    canonical_book_id,
    JSONB_OBJECT_AGG(key, value) AS metadata_sources
  FROM metadata_values
  GROUP BY canonical_book_id
)
UPDATE public."Book" canonical
SET
  description = merged.description,
  year = merged.year,
  pages = merged.pages,
  cover = merged.cover,
  genre = merged.genre,
  rating = merged.rating,
  "buyLinks" = merged.buy_links,
  "googleId" = merged.google_id,
  "openLibraryId" = merged.open_library_id,
  "authorId" = merged.author_id,
  "isVerified" = merged.is_verified,
  "isNotable" = merged.is_notable,
  "enrichmentSource" = merged.enrichment_source,
  "lastEnrichedAt" = merged.last_enriched_at,
  "lastDiscoveredAt" = merged.last_discovered_at,
  "metadataSources" = COALESCE(merged_metadata.metadata_sources, '{}'::jsonb)
FROM merged
LEFT JOIN merged_metadata USING (canonical_book_id)
WHERE canonical.id = merged.canonical_book_id;

WITH merged_user_books AS (
  SELECT
    ub."userId",
    m.canonical_book_id AS book_id,
    (ARRAY_AGG(ub.status ORDER BY ub."addedAt" DESC, ub."bookId")
      FILTER (WHERE ub.status IS NOT NULL))[1] AS status,
    MIN(ub."addedAt") AS added_at,
    BOOL_OR(COALESCE(ub."addedViaQuote", false)) AS added_via_quote
  FROM public."UserBook" ub
  JOIN pg_temp.book_uri_merge m ON m.book_id = ub."bookId"
  GROUP BY ub."userId", m.canonical_book_id
)
INSERT INTO public."UserBook" AS existing
  ("userId", "bookId", status, "addedAt", "addedViaQuote")
SELECT "userId", book_id, status, added_at, added_via_quote
FROM merged_user_books
ON CONFLICT ("userId", "bookId") DO UPDATE SET
  status = COALESCE(EXCLUDED.status, existing.status),
  "addedAt" = LEAST(existing."addedAt", EXCLUDED."addedAt"),
  "addedViaQuote" = COALESCE(existing."addedViaQuote", false)
    OR COALESCE(EXCLUDED."addedViaQuote", false);

-- Keep the newest review per user and merged book; remap its reports before deleting older reviews.
CREATE TEMP TABLE review_uri_merge ON COMMIT DROP AS
SELECT
  review_id,
  canonical_review_id,
  canonical_book_id
FROM (
  SELECT
    r.id AS review_id,
    m.canonical_book_id,
    FIRST_VALUE(r.id) OVER (
      PARTITION BY r."userId", m.canonical_book_id
      ORDER BY r."createdAt" DESC, r.id DESC
    ) AS canonical_review_id
  FROM public."Review" r
  JOIN pg_temp.book_uri_merge m ON m.book_id = r."bookId"
) ranked_reviews;

CREATE TEMP TABLE report_uri_merge ON COMMIT DROP AS
SELECT
  r."reporterId",
  m.canonical_review_id,
  (ARRAY_AGG(
    r.id
    ORDER BY (r."reviewId" = m.canonical_review_id) DESC, r."createdAt" DESC, r.id DESC
  ))[1] AS keep_report_id,
  ARRAY_AGG(r.id) AS report_ids,
  STRING_AGG(DISTINCT r.reason, E'\n' ORDER BY r.reason) AS reason,
  (ARRAY_AGG(r.status ORDER BY r."createdAt" DESC, r.id DESC))[1] AS status,
  MIN(r."createdAt") AS created_at
FROM public."Report" r
JOIN pg_temp.review_uri_merge m ON m.review_id = r."reviewId"
GROUP BY r."reporterId", m.canonical_review_id;

UPDATE public."Report" r
SET
  "reviewId" = m.canonical_review_id,
  reason = m.reason,
  status = m.status,
  "createdAt" = m.created_at
FROM pg_temp.report_uri_merge m
WHERE r.id = m.keep_report_id;

DELETE FROM public."Report" r
USING pg_temp.report_uri_merge m
WHERE r.id = ANY(m.report_ids)
  AND r.id <> m.keep_report_id;

DELETE FROM public."Review" r
USING pg_temp.review_uri_merge m
WHERE r.id = m.review_id
  AND r.id <> m.canonical_review_id;

UPDATE public."Review" r
SET "bookId" = m.canonical_book_id
FROM pg_temp.review_uri_merge m
WHERE r.id = m.canonical_review_id
  AND r."bookId" <> m.canonical_book_id;

UPDATE public."Edition" e
SET "bookId" = m.canonical_book_id
FROM pg_temp.book_uri_merge m
WHERE e."bookId" = m.book_id
  AND m.book_id <> m.canonical_book_id;

UPDATE public."Laureate" l
SET "bookId" = m.canonical_book_id
FROM pg_temp.book_uri_merge m
WHERE l."bookId" = m.book_id
  AND m.book_id <> m.canonical_book_id;

UPDATE public."Quote" q
SET "bookId" = m.canonical_book_id
FROM pg_temp.book_uri_merge m
WHERE q."bookId" = m.book_id
  AND m.book_id <> m.canonical_book_id;

UPDATE public."_SimilarBooks" s
SET "A" = m.canonical_book_id
FROM pg_temp.book_uri_merge m
WHERE s."A" = m.book_id
  AND m.book_id <> m.canonical_book_id;

UPDATE public."_SimilarBooks" s
SET "B" = m.canonical_book_id
FROM pg_temp.book_uri_merge m
WHERE s."B" = m.book_id
  AND m.book_id <> m.canonical_book_id;

DELETE FROM public."_SimilarBooks"
WHERE "A" = "B";

WITH duplicate_edges AS (
  SELECT
    ctid,
    ROW_NUMBER() OVER (PARTITION BY "A", "B" ORDER BY ctid) AS row_number
  FROM public."_SimilarBooks"
)
DELETE FROM public."_SimilarBooks" s
USING duplicate_edges d
WHERE s.ctid = d.ctid
  AND d.row_number > 1;

DELETE FROM public."UserBook" ub
USING pg_temp.book_uri_merge m
WHERE ub."bookId" = m.book_id
  AND m.book_id <> m.canonical_book_id;

DELETE FROM public."Book" b
USING pg_temp.book_uri_merge m
WHERE b.id = m.book_id
  AND m.book_id <> m.canonical_book_id;

CREATE UNIQUE INDEX IF NOT EXISTS "Author_inventaireUri_unique_idx"
  ON public."Author" ("inventaireUri");

CREATE UNIQUE INDEX IF NOT EXISTS "Book_inventaireUri_unique_idx"
  ON public."Book" ("inventaireUri");
