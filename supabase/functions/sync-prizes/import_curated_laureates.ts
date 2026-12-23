/**
 * Idempotent import of curated laureate entries (editorial source of truth).
 * Run from supabase/functions/ with:
 *   deno run --allow-env --allow-net --allow-read sync-prizes/import_curated_laureates.ts
 */
import { sql } from '../_shared/db.ts';

interface CuratedLaureate {
  year: number;
  authorName: string;
  authorQid: string;
  workTitle: string;
  source: 'curated' | 'wikipedia';
}

interface CuratedPrize {
  prizeUri: string;
  prizeName: string;
  laureates: CuratedLaureate[];
}

const dataPath = new URL('./curated_laureates.json', import.meta.url);
const prizes = JSON.parse(await Deno.readTextFile(dataPath)) as CuratedPrize[];

let imported = 0;

for (const prize of prizes) {
  const [prizeRow] = await sql`
    INSERT INTO "LiteraryPrize" (name, "inventaireUri")
    VALUES (${prize.prizeName}, ${prize.prizeUri})
    ON CONFLICT ("inventaireUri") DO NOTHING
    RETURNING id
  `;
  let prizeId = prizeRow?.id as number | undefined;
  if (!prizeId) {
    const [existing] = await sql`
      SELECT id FROM "LiteraryPrize" WHERE "inventaireUri" = ${prize.prizeUri} LIMIT 1
    `;
    prizeId = existing?.id;
  }
  if (!prizeId) {
    console.error(`[curated] Could not resolve prize ${prize.prizeUri}`);
    continue;
  }

  for (const entry of prize.laureates) {
    const authorUri = `wd:${entry.authorQid}`;
    const [author] = await sql`
      INSERT INTO "Author" (name, "inventaireUri")
      VALUES (${entry.authorName}, ${authorUri})
      ON CONFLICT ("inventaireUri") DO UPDATE SET
        name = COALESCE("Author".name, EXCLUDED.name)
      RETURNING id
    `;

    await sql`
      INSERT INTO "Laureate" ("prizeId", year, "authorId", "workTitle", "source")
      VALUES (${prizeId}, ${entry.year}, ${author.id}, ${entry.workTitle}, ${entry.source})
      ON CONFLICT ("prizeId", year, "authorId") DO UPDATE SET
        "workTitle" = EXCLUDED."workTitle",
        "source"    = EXCLUDED."source"
      WHERE "Laureate"."source" = 'wikidata'
    `;
    imported++;
  }
  console.log(`[curated] Imported ${prize.laureates.length} laureates for ${prize.prizeName}`);
}

console.log(`[curated] Done: ${imported} laureates.`);
await sql.end();
