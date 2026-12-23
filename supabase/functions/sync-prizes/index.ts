/**
 * Edge Function: /sync-prizes
 * Strategy: "Lazy Population" — every laureate author + book is persisted
 * in the shared catalogue (Author/Book tables) during sync.
 * Future requests are served from local DB, no external calls needed.
 */
// @ts-ignore deno
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { handleCors, json, error } from '../_shared/cors.ts';
import { sql } from '../_shared/db.ts';
import { claimPrizeSync, releasePrizeSync } from '../_shared/prizeSyncLease.ts';
import { getInventaireEntities, resolveImageUrl, getBatchInventaireSearchMetadata, getBestNativeCovers, fetchWikipediaSynopsis, findWorkUriByTitleAndAuthor } from '../_shared/inventaire.api.ts';
import { getPrizeLaureates, wikidataFetch, WikidataUnavailableError, type WikidataLaureate } from '../_shared/wikidata.ts';

// ─── Helpers ────────────────────────────────────────────────────────────────

const getLabel = (entity: any): string | null => {
  const labels = entity?.labels || {};
  return labels['fr'] || labels['en'] || null;
};

const getDescription = (entity: any): string | null => {
  const desc = entity?.descriptions || {};
  return desc['fr'] || desc['en'] || null;
};

const resolveEntityImage = (entity: any): string | null => {
  if (!entity?.image) return null;
  const raw = typeof entity.image === 'string'
    ? entity.image
    : (entity.image.url || entity.image.file || null);
  return resolveImageUrl(raw);
};

const getClaimValue = (entity: any, prop: string): string | null => {
  const values = entity?.claims?.[prop];
  return values?.[0] || null;
};

async function upsertBookFromUri(
  workUri: string,
  authorId: number,
  fallbackTitle: string | null,
  entity?: any,
  nativeCover?: string | null,
  searchImage?: string | null
): Promise<number | null> {
  const workEntity = entity ?? (await getInventaireEntities([workUri]))[workUri];
  const bookTitle = getLabel(workEntity) || fallbackTitle || null;
  if (!bookTitle) return null;

  // Cover priority: best native edition cover > search metadata image > work entity image.
  let bookCover = nativeCover || null;
  if (!bookCover && searchImage) bookCover = searchImage;
  if (!bookCover) bookCover = resolveEntityImage(workEntity);

  const yearRaw = getClaimValue(workEntity, 'wdt:P577');
  const bookYear = yearRaw ? parseInt(yearRaw.substring(0, 4)) : null;

  const [book] = await sql`
    INSERT INTO "Book" (title, cover, year, "authorId", "inventaireUri")
    VALUES (${bookTitle}, ${bookCover}, ${bookYear}, ${authorId}, ${workUri})
    ON CONFLICT ("inventaireUri") DO UPDATE SET
      title       = COALESCE(EXCLUDED.title, "Book".title),
      cover       = COALESCE("Book".cover, EXCLUDED.cover),
      year        = COALESCE(EXCLUDED.year, "Book".year)
    RETURNING id
  `;
  return book.id;
}

async function getPrizeWikidataDetails(qid: string): Promise<{ inceptionYear: number | null, founder: string | null } | null> {
  try {
    const sparql = `
        SELECT ?inception ?conferredByLabel ?founderLabel WHERE {
          OPTIONAL { wd:${qid} wdt:P571 ?inception . }
          OPTIONAL {
            wd:${qid} wdt:P1027 ?conferredBy .
            OPTIONAL { ?conferredBy rdfs:label ?lblFr. FILTER(LANG(?lblFr) = "fr") }
            OPTIONAL { ?conferredBy rdfs:label ?lblEn. FILTER(LANG(?lblEn) = "en") }
            BIND(COALESCE(?lblFr, ?lblEn) AS ?conferredByLabel)
          }
          OPTIONAL {
            wd:${qid} wdt:P112 ?founder .
            OPTIONAL { ?founder rdfs:label ?lblFounderFr. FILTER(LANG(?lblFounderFr) = "fr") }
            OPTIONAL { ?founder rdfs:label ?lblFounderEn. FILTER(LANG(?lblFounderEn) = "en") }
            BIND(COALESCE(?lblFounderFr, ?lblFounderEn) AS ?founderLabel)
          }
        } LIMIT 1
    `;
    const url = `https://query-next.wikidata.org/sparql?query=${encodeURIComponent(sparql)}&format=json`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'QuotexApp/1.0 (contact: support@quotex.app)',
        'Accept': 'application/sparql-results+json'
      }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const binding = data.results?.bindings?.[0];
    if (!binding) return null;

    const inceptionRaw = binding.inception?.value;
    const inceptionYear = inceptionRaw ? parseInt(inceptionRaw.substring(0, 4)) : null;
    const founder = binding.conferredByLabel?.value || binding.founderLabel?.value || null;

    return { inceptionYear, founder };
  } catch (e) {
    console.error(`[sync-prizes] Error fetching SPARQL details for ${qid}:`, e);
    return null;
  }
}

/**
 * Post-sync observability: curated laureate entries that are absent from (or
 * incomplete in) the WDQS response point to Wikidata statements/qualifiers
 * worth contributing back. Logged only, never blocks or alters the sync.
 */
async function logWikidataCurationGaps(
  prizeId: number,
  qid: string,
  laureates: WikidataLaureate[]
): Promise<void> {
  const curatedRows = await sql`
    SELECT l.year, l."workTitle", a."inventaireUri" AS "authorUri"
    FROM "Laureate" l
    JOIN "Author" a ON a.id = l."authorId"
    WHERE l."prizeId" = ${prizeId} AND l."source" <> 'wikidata'
    ORDER BY l.year DESC
  `;
  if (curatedRows.length === 0) return;

  const wdYears = new Set(laureates.map(l => l.year));
  const wdLaureateKeys = new Set(laureates.map(l => `${l.year}:${l.authorQid}`));
  const wdWithWork = new Set(
    laureates.filter(l => l.workQid).map(l => `${l.year}:${l.authorQid}`)
  );

  for (const row of curatedRows) {
    const authorQid = row.authorUri?.startsWith('wd:')
      ? row.authorUri.substring(3)
      : null;
    const key = `${row.year}:${authorQid}`;
    const itemLink = authorQid ? `https://www.wikidata.org/wiki/${authorQid}#P166` : 'unknown QID';

    if (!wdYears.has(row.year)) {
      console.warn(`[sync-prizes] Wikidata gap (no award year in WDQS): ${qid} / ${row.year} / ${row.workTitle}`);
    } else if (!wdLaureateKeys.has(key)) {
      console.warn(`[sync-prizes] Wikidata gap (missing P166 statement): ${row.year} / ${row.workTitle} / ${itemLink}`);
    } else if (!wdWithWork.has(key)) {
      console.warn(`[sync-prizes] Wikidata gap (missing pq:P1686): ${row.year} / ${row.workTitle} / ${itemLink}`);
    }
  }
}

// Batch fetch from Inventaire in chunks of 50
async function batchFetchEntities(uris: string[]): Promise<Record<string, any>> {
  const result: Record<string, any> = {};
  const CHUNK = 50;
  for (let i = 0; i < uris.length; i += CHUNK) {
    const chunk = uris.slice(i, i + CHUNK);
    const entities = await getInventaireEntities(chunk);
    Object.assign(result, entities);
  }
  return result;
}

// ─── Handler ────────────────────────────────────────────────────────────────

serve(async (req: Request) => {
  const corsResp = handleCors(req);
  if (corsResp) return corsResp;

  if (req.method !== 'POST') return error('Method not allowed', 405);

  let prizeLease: { prizeId: number; lockId: string } | null = null;
  let syncSucceeded = false;
  try {
    const { prizeName, prizeUri, offset = 0, limit = 30 } = await req.json();
    let uri = prizeUri;

    // 1. Resolve URI if only a name was given
    if (!uri && prizeName) {
      console.log(`[sync-prizes] Searching for prize: ${prizeName}`);
      const wdUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(prizeName)}&language=fr&format=json&origin=*&type=item`;
      const wdRes = await wikidataFetch(wdUrl);
      const wdData = await wdRes.json();
      if (wdData.search?.length > 0) {
        uri = `wd:${wdData.search[0].id}`;
      }
    }

    if (!uri) return error('Could not find prize URI', 404);
    if (!uri.startsWith('wd:')) return error('Only Wikidata URIs are supported', 400);

    const qid = uri.substring(3);
    const isMetadataSync = offset === 0;

    if (isMetadataSync) {
      const [existingPrize] = await sql`
        SELECT id FROM "LiteraryPrize" WHERE "inventaireUri" = ${uri} LIMIT 1
      `;
      if (existingPrize) {
        const claim = await claimPrizeSync(uri, null, existingPrize.id);
        if ('skippedReason' in claim) {
          return json({
            success: true,
            prizeId: claim.prizeId,
            skipped: true,
            reason: claim.skippedReason,
          });
        }
        prizeLease = claim;
      }
    }

    // 2. Fetch prize details from Inventaire → upsert in LiteraryPrize
    console.log(`[sync-prizes] Fetching prize details for ${uri}`);
    const prizeEntities = await getInventaireEntities([uri]);
    const prizeEntity = prizeEntities[uri];
    if (!prizeEntity) return error('Prize entity not found on Inventaire', 404);

    const prizeName_ = getLabel(prizeEntity) || 'Unknown Prize';
    const prizeImage = resolveEntityImage(prizeEntity);

    if (isMetadataSync && !prizeLease) {
      const claim = await claimPrizeSync(uri, prizeName_);
      if ('skippedReason' in claim) {
        return json({
          success: true,
          prizeId: claim.prizeId,
          skipped: true,
          reason: claim.skippedReason,
        });
      }
      prizeLease = claim;
    }

    // 2a. Resolve Wikipedia synopsis if possible
    const sitelinks = prizeEntity?.sitelinks || {};
    const wikipediaTitle = sitelinks['frwiki']?.title || sitelinks['enwiki']?.title || null;
    let prizeDesc = getDescription(prizeEntity);

    if (wikipediaTitle) {
      try {
        console.log(`[sync-prizes] Fetching Wikipedia synopsis for: ${wikipediaTitle}`);
        const wikiSynopsis = await fetchWikipediaSynopsis(wikipediaTitle, 'fr');
        if (wikiSynopsis) {
          prizeDesc = wikiSynopsis;
        }
      } catch (e) {
        console.warn(`[sync-prizes] Failed to fetch Wikipedia synopsis for ${wikipediaTitle}:`, e);
      }
    }

    // 2b. Fetch Wikidata details (inceptionYear, founder)
    let inceptionYear: number | null = null;
    let founder: string | null = null;
    try {
      console.log(`[sync-prizes] Fetching Wikidata SPARQL details for: ${qid}`);
      const extDetails = await getPrizeWikidataDetails(qid);
      if (extDetails) {
        inceptionYear = extDetails.inceptionYear;
        founder = extDetails.founder;
      }
    } catch (e) {
      console.warn(`[sync-prizes] Failed to fetch external Wikidata details for ${qid}:`, e);
    }

    // 3. Fetch laureates list from Wikidata SPARQL before writing anything.
    //    A WDQS outage must not be mistaken for an empty laureates list.
    console.log(`[sync-prizes] Fetching laureates for QID: ${qid}`);
    let laureates: WikidataLaureate[];
    try {
      laureates = await getPrizeLaureates(qid);
    } catch (e) {
      if (e instanceof WikidataUnavailableError) {
        return error('Wikidata Query Service unavailable', 503);
      }
      throw e;
    }

    const [prize] = await sql`
      INSERT INTO "LiteraryPrize" (name, description, image, "inventaireUri", "wikipediaTitle", "inceptionYear", "founder")
      VALUES (${prizeName_}, ${prizeDesc}, ${prizeImage}, ${uri}, ${wikipediaTitle}, ${inceptionYear}, ${founder})
      ON CONFLICT ("inventaireUri") DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        image = EXCLUDED.image,
        "wikipediaTitle" = EXCLUDED."wikipediaTitle",
        "inceptionYear" = EXCLUDED."inceptionYear",
        "founder" = EXCLUDED."founder"
      RETURNING id
    `;
    console.log(`[sync-prizes] Prize upserted: "${prizeName_}" (id=${prize.id})`);

    // Slice based on pagination parameters
    const recentLaureates = laureates.slice(offset, offset + limit);
    console.log(`[sync-prizes] Processing batch of ${recentLaureates.length} laureates (offset: ${offset}, limit: ${limit})`);

    // 4. Collect all unique URIs to batch-fetch from Inventaire
    const authorUris = [...new Set(
      recentLaureates.filter(l => l.authorQid).map(l => `wd:${l.authorQid}`)
    )];
    const workUris = [...new Set(
      recentLaureates.filter(l => l.workQid).map(l => `wd:${l.workQid}`)
    )];

    console.log(`[sync-prizes] Batch-fetching ${authorUris.length} authors + ${workUris.length} works from Inventaire`);
    const [authorEntities, workEntities, workSearchMetadata, bestNativeCovers] = await Promise.all([
      batchFetchEntities(authorUris),
      batchFetchEntities(workUris),
      getBatchInventaireSearchMetadata(workUris),
      getBestNativeCovers(workUris),  // Same cover logic as full enrichment
    ]);

    // 5. For each laureate: upsert Author → upsert Book → upsert Laureate
    let synced = 0;
    let authorsCreated = 0;
    let booksCreated = 0;

    console.log(`[sync-prizes] Starting loop for ${recentLaureates.length} laureates...`);

    for (const l of recentLaureates) {
      try {
        if (!l.year || !l.authorQid) {
          console.log(`[sync-prizes] Skipping laureate ${l.year || 'unknown year'} (missing authorQid)`);
          continue;
        }

        const authorUri = `wd:${l.authorQid}`;
        const authorEntity = authorEntities[authorUri];

        // Upsert Author into shared catalogue
        const authorName = getLabel(authorEntity) || l.authorName || null;
        const authorImage = resolveEntityImage(authorEntity);
        const birthDate = getClaimValue(authorEntity, 'wdt:P569')?.substring(0, 4) || null;

        const [author] = await sql`
          INSERT INTO "Author" (name, image, "birthDate", "inventaireUri")
          VALUES (${authorName}, ${authorImage}, ${birthDate}, ${authorUri})
          ON CONFLICT ("inventaireUri") DO UPDATE SET
            name        = COALESCE(EXCLUDED.name, "Author".name),
            image       = COALESCE(EXCLUDED.image, "Author".image),
            "birthDate" = COALESCE(EXCLUDED."birthDate", "Author"."birthDate")
          RETURNING id
        `;
        authorsCreated++;

        // Upsert Book into shared catalogue.
        // When WDQS has no pq:P1686 work, fall back to a curated workTitle and
        // resolve it through Inventaire (title + author matching).
        let bookId: number | null = null;
        let curatedTitle: string | null = null;
        let existingBookId: number | null = null;

        if (!l.workQid) {
          const [existingLaureate] = await sql`
            SELECT "workTitle", "bookId", "source" FROM "Laureate"
            WHERE "prizeId" = ${prize.id} AND year = ${l.year} AND "authorId" = ${author.id}
            LIMIT 1
          `;
          curatedTitle = existingLaureate && existingLaureate.source !== 'wikidata'
            ? (existingLaureate.workTitle ?? null)
            : null;
          existingBookId = existingLaureate?.bookId ?? null;
        }

        if (l.workQid) {
          const workUri = `wd:${l.workQid}`;
          bookId = await upsertBookFromUri(
            workUri,
            author.id,
            l.workTitle || null,
            workEntities[workUri],
            bestNativeCovers[workUri],
            workSearchMetadata[workUri]?.image
          );
          if (bookId) booksCreated++;
        } else if (curatedTitle && !existingBookId && authorName) {
          const resolvedUri = await findWorkUriByTitleAndAuthor(curatedTitle, authorName);
          if (resolvedUri?.startsWith('wd:')) {
            const [resolvedEntities, resolvedCovers, resolvedMeta] = await Promise.all([
              getInventaireEntities([resolvedUri]),
              getBestNativeCovers([resolvedUri]),
              getBatchInventaireSearchMetadata([resolvedUri]),
            ]);
            bookId = await upsertBookFromUri(
              resolvedUri,
              author.id,
              curatedTitle,
              resolvedEntities[resolvedUri],
              resolvedCovers[resolvedUri],
              resolvedMeta[resolvedUri]?.image
            );
            if (bookId) booksCreated++;
          }
        }

        // Upsert Laureate; curated/wikipedia entries are protected from WDQS writes.
        await sql`
          INSERT INTO "Laureate" ("prizeId", year, "authorId", "bookId")
          VALUES (${prize.id}, ${l.year}, ${author.id}, ${bookId})
          ON CONFLICT ("prizeId", year, "authorId") DO UPDATE SET
            "bookId" = EXCLUDED."bookId"
          WHERE "Laureate"."source" = 'wikidata'
        `;
        // Fill a missing Book link on curated entries without touching workTitle/source.
        if (bookId && !existingBookId) {
          await sql`
            UPDATE "Laureate" SET "bookId" = ${bookId}
            WHERE "prizeId" = ${prize.id} AND year = ${l.year} AND "authorId" = ${author.id}
              AND "bookId" IS NULL
          `;
        }

        synced++;
        if (synced % 10 === 0) {
          console.log(`[sync-prizes] Progress: ${synced}/${recentLaureates.length} laureates synced...`);
        }
      } catch (itemError: any) {
        console.error(`[sync-prizes] ❌ Error on laureate ${l.year}/${l.authorName}:`, itemError.message);
      }
    }

    console.log(`[sync-prizes] ✅ SUCCESS: ${synced} laureates, ${authorsCreated} authors, ${booksCreated} books updated in catalogue.`);

    // Non-blocking check: curated years absent from WDQS highlight Wikidata
    // statements / pq:P1686 qualifiers worth adding back upstream.
    try {
      await logWikidataCurationGaps(prize.id, qid, laureates);
    } catch (gapError) {
      console.warn('[sync-prizes] Failed to log Wikidata curation gaps:', gapError);
    }

    syncSucceeded = true;
    return json({
      success: true,
      prizeId: prize.id,
      prizeName: prizeName_,
      laureatesCount: synced,
      hasMore: offset + limit < laureates.length,
    });

  } catch (e: any) {
    console.error('[sync-prizes] Fatal error:', e);
    return error(e.message, 500);
  } finally {
    const lease = prizeLease;
    if (lease) {
      await releasePrizeSync(lease.prizeId, lease.lockId, syncSucceeded)
        .catch((leaseError: unknown) => {
          console.error(`[sync-prizes] Failed to release sync lease for prize ${lease.prizeId}:`, leaseError);
        });
    }
  }
});
