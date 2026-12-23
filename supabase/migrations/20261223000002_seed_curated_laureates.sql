-- Curated laureates for the Prix Goncourt des Lycéens (editorial source of truth).
-- Wikidata lacks pq:P1686 for 2025 and 2026, so the awarded works are recorded here
-- and displayed via "Laureate"."workTitle" until Wikidata is completed upstream.
-- Idempotent: never overwrites an existing curated/wikipedia entry.

INSERT INTO "LiteraryPrize" (name, "inventaireUri")
VALUES ('Prix Goncourt des Lycéens', 'wd:Q930356')
ON CONFLICT ("inventaireUri") DO NOTHING;

INSERT INTO "Author" (name, "inventaireUri")
VALUES ('Nathacha Appanah', 'wd:Q467796'), ('Lilia Hassaine', 'wd:Q99761756')
ON CONFLICT ("inventaireUri") DO NOTHING;

INSERT INTO "Laureate" ("prizeId", year, "authorId", "workTitle", "source")
SELECT p.id, v.year, a.id, v."workTitle", 'wikipedia'
FROM (VALUES
  (2025, 'wd:Q467796', 'La Nuit au cœur'),
  (2026, 'wd:Q99761756', 'JE')
) AS v(year, "authorUri", "workTitle")
JOIN "LiteraryPrize" p ON p."inventaireUri" = 'wd:Q930356'
JOIN "Author" a ON a."inventaireUri" = v."authorUri"
ON CONFLICT ("prizeId", year, "authorId") DO UPDATE SET
  "workTitle" = EXCLUDED."workTitle",
  "source"    = EXCLUDED."source"
WHERE "Laureate"."source" = 'wikidata';
