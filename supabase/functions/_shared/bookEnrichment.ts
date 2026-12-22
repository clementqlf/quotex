/**
 * bookEnrichment.ts — Ported from server/src/services/bookEnrichment.ts
 * Prisma replaced with postgres.js.
 */
import { sql } from './db.ts';
import {
  enrichWorkMetadata,
  enrichAuthorWithInventaire,
  findWorkUriByTitleAndAuthor,
  mergeBooks,
} from './inventaire.ts';
import { bookSearchService } from './bookProviders.ts';

interface BookWithAuthor {
  id: number;
  title: string;
  cover: string | null;
  description?: string | null;
  inventaireUri: string | null;
  googleId?: string | null;
  authorId: number | null;
  pages: number | null;
  year: number | null;
  genre: string | null;
  lastEnrichedAt: string | Date | null;
  metadataSources?: Record<string, string> | string | null;
  author?: {
    id: number;
    name: string;
  } | null;
}

export const bookEnrichmentQueue: Set<number> = new Set();
const BOOK_ENRICHMENT_LEASE_MINUTES = 15;

const acquireBookEnrichmentLock = async (bookId: number): Promise<string | null> => {
  const lockId = crypto.randomUUID();
  const rows = await sql`
    UPDATE "Book"
    SET "isEnriching" = true, "enrichmentStartedAt" = now(), "enrichmentLockId" = ${lockId}::uuid
    WHERE id = ${bookId}
      AND (
        "isEnriching" = false
        OR "enrichmentStartedAt" IS NULL
        OR "enrichmentStartedAt" < now() - (${BOOK_ENRICHMENT_LEASE_MINUTES} * interval '1 minute')
      )
    RETURNING id
  `;
  return rows.length ? lockId : null;
};

const releaseBookEnrichmentLock = async (bookId: number, lockId: string): Promise<void> => {
  await sql`
    UPDATE "Book"
    SET "isEnriching" = false, "enrichmentStartedAt" = NULL, "enrichmentLockId" = NULL
    WHERE id = ${bookId} AND "enrichmentLockId" = ${lockId}::uuid
  `;
};

export const enrichBookWithInventaire = async (bookId: number): Promise<boolean | null> => {
  if (bookEnrichmentQueue.has(bookId)) {
    console.log(`[BookEnrichment] Already in queue for book ${bookId}. Skipping.`);
    return null;
  }
  bookEnrichmentQueue.add(bookId);
  console.log(`[BookEnrichment] Queue add: ${bookId} (size: ${bookEnrichmentQueue.size})`);
  let lockId: string | null = null;
  try {
    lockId = await acquireBookEnrichmentLock(bookId);
    if (!lockId) {
      console.log(`[BookEnrichment] Another worker is enriching book ${bookId}. Skipping.`);
      return null;
    }
    return await enrichBookWithInventaireInternal(bookId);
  } finally {
    try {
      if (lockId) await releaseBookEnrichmentLock(bookId, lockId);
    } finally {
      bookEnrichmentQueue.delete(bookId);
    }
  }
};

const enrichBookWithInventaireInternal = async (bookId: number, force = false): Promise<boolean | null> => {
  try {
    const bookRows = await sql`SELECT * FROM "Book" WHERE id = ${bookId} LIMIT 1` as unknown as BookWithAuthor[];
    const book = bookRows[0];
    if (!book) {
      console.error(`[BookEnrichment] Book ID ${bookId} not found in database.`);
      return null;
    }

    const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
    const lastEnriched = book.lastEnrichedAt ? new Date(book.lastEnrichedAt).getTime() : 0;
    const isIncomplete = !book.description || book.description.trim().length < 30 || !book.cover;

    if (!force && !isIncomplete && Date.now() - lastEnriched < SEVEN_DAYS) {
      console.log(`[BookEnrichment] Book "${book.title}" recently enriched & complete. Skipping.`);
      return null;
    }

    await sql`UPDATE "Book" SET "lastEnrichedAt" = now() WHERE id = ${bookId}`;

    let enriched = null;
    let authorName = (book.author as any)?.name || '';

    if (book.inventaireUri && !book.inventaireUri.startsWith('googlebooks:')) {
      console.log(`[BookEnrichment] Fetching metadata from Inventaire for URI: ${book.inventaireUri}`);
      enriched = await enrichWorkMetadata(book.inventaireUri);
    }

    // Fallback: If no inventaireUri or Inventaire returned no description/cover, search via bookSearchService
    if (!enriched || (!enriched.description && !enriched.image)) {
      console.log(`[BookEnrichment] Searching fallback via bookSearchService for "${book.title}" by "${authorName}"`);
      const searchMatch = await bookSearchService.resolveSequentialMatch(book.title, authorName);
      if (searchMatch) {
        enriched = {
          title: searchMatch.title,
          description: searchMatch.description,
          image: searchMatch.cover,
          year: searchMatch.year,
          pages: searchMatch.pages,
          genre: searchMatch.genre,
          inventaireUri: searchMatch.inventaireUri || searchMatch.uri,
          googleId: searchMatch.googleId,
          metadataSources: searchMatch.metadataSources,
        };
      }
    }

    console.log(`[BookEnrichment] Resolved metadata: ${enriched ? 'Data found' : 'No data'}`);

    if (enriched) {
      const updateData: Record<string, unknown> = {
        lastEnrichedAt: new Date(),
        isVerified: true,
        enrichmentSource: 'composite',
      };

      if (enriched.inventaireUri && !book.inventaireUri) {
        updateData.inventaireUri = enriched.inventaireUri;
      }
      if (enriched.googleId && !book.googleId) {
        updateData.googleId = enriched.googleId;
      }

      // Title standardization / merge
      if (enriched.title && book.title !== enriched.title) {
        console.log(`✨ [BookEnrichment] Title correction for book ${bookId}: "${book.title}" -> "${enriched.title}"`);
        const targetRows = await sql`
          SELECT id, "inventaireUri" FROM "Book"
          WHERE title = ${enriched.title} AND "authorId" = ${book.authorId} AND id != ${bookId}
          LIMIT 1
        `;
        if (targetRows.length > 0) {
          console.log(`🔗 [BookEnrichment] Merging book ${bookId} into existing book ${targetRows[0].id} ("${enriched.title}")`);
          await mergeBooks(bookId, targetRows[0].id);
          if (!targetRows[0].inventaireUri && enriched.inventaireUri) {
            await sql`UPDATE "Book" SET "inventaireUri" = ${enriched.inventaireUri} WHERE id = ${targetRows[0].id}`.catch(() => {});
          }
          return true;
        }
        updateData.title = enriched.title;
      }

      if (enriched.description && (!book.description || enriched.description.length > book.description.length)) {
        updateData.description = enriched.description;
      }
      if (enriched.pages && (!book.pages || book.pages === 0)) updateData.pages = enriched.pages;
      if (enriched.year && (!book.year || book.year === 0)) updateData.year = enriched.year;
      if (enriched.genre && (!book.genre || book.genre === 'Unknown' || book.genre === '')) {
        updateData.genre = enriched.genre;
      }

      if (enriched.image && enriched.image.trim().length > 0) {
        updateData.cover = enriched.image;
      }

      if (enriched.metadataSources) {
        const currentMeta = book.metadataSources
          ? (typeof book.metadataSources === 'string' ? JSON.parse(book.metadataSources) : book.metadataSources)
          : {};
        updateData.metadataSources = JSON.stringify({ ...currentMeta, ...enriched.metadataSources });
      }

      if (Object.keys(updateData).length > 0) {
        console.log(`[BookEnrichment] Updating book ${bookId} with ${Object.keys(updateData).join(', ')}`);
        await sql`UPDATE "Book" SET ${sql(updateData)} WHERE id = ${bookId}`;
      }

      // Upsert editions
      if (enriched.editions && Array.isArray(enriched.editions)) {
        for (const ed of enriched.editions) {
          await sql`
            INSERT INTO "Edition" ("inventaireUri", isbn, title, "publishDate", "publisherUri", "languageUri", cover, "bookId")
            VALUES (${ed.inventaireUri}, ${ed.isbn ?? null}, ${ed.title ?? null}, ${ed.publishDate ?? null},
                    ${ed.publisherUri ?? null}, ${ed.languageUri ?? null}, ${ed.cover ?? null}, ${bookId})
            ON CONFLICT ("inventaireUri") DO UPDATE SET
              isbn = EXCLUDED.isbn, title = EXCLUDED.title, "publishDate" = EXCLUDED."publishDate",
              "publisherUri" = EXCLUDED."publisherUri", "languageUri" = EXCLUDED."languageUri",
              cover = EXCLUDED.cover, "bookId" = EXCLUDED."bookId"
          `.catch((err: any) => console.error(`[BookEnrichment] Edition upsert failed:`, err));
        }
      }

      // Trigger author enrichment
      if (enriched.authorUris && Array.isArray(enriched.authorUris) && book.authorId) {
        for (const authorUri of enriched.authorUris) {
          console.log(`[BookEnrichment] Triggering linked author enrichment: ${authorUri}`);
          await enrichAuthorWithInventaire(book.authorId, undefined, authorUri, true).catch((e: any) =>
            console.error(`[BookEnrichment] Author enrichment failed:`, e)
          );
        }
      }

      console.log(`[BookEnrichment] Enrichment complete for book ${bookId} ("${enriched.title || book.title}")`);

      return true;
    }
    return null;
  } catch (e) {
    console.error(`[BookEnrichment] Error for book ${bookId}:`, e);
    return null;
  } finally {
    console.log(`[BookEnrichment] Enrichment work finished for book ${bookId}`);
  }
};

export const discoverAndEnrichBook = async (bookId: number): Promise<void> => {
  if (bookEnrichmentQueue.has(bookId)) {
    console.log(`[BookEnrichment/Discovery] Already in queue for book ${bookId}. Skipping.`);
    return;
  }
  bookEnrichmentQueue.add(bookId);

  let lockId: string | null = null;
  try {
    lockId = await acquireBookEnrichmentLock(bookId);
    if (!lockId) {
      console.log(`[BookEnrichment/Discovery] Another worker is enriching book ${bookId}. Skipping.`);
      return;
    }

    const rows = await sql`
      SELECT b.*, row_to_json(a) as author FROM "Book" b
      LEFT JOIN "Author" a ON a.id = b."authorId"
      WHERE b.id = ${bookId}
      LIMIT 1
    ` as unknown as BookWithAuthor[];
    const book = rows[0];
    if (!book) {
      console.error(`[BookEnrichment/Discovery] Book ID ${bookId} not found in database.`);
      return;
    }

    const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
    const lastEnriched = book.lastEnrichedAt ? new Date(book.lastEnrichedAt).getTime() : 0;
    if (Date.now() - lastEnriched < SEVEN_DAYS) {
      console.log(`[BookEnrichment/Discovery] Book "${book.title}" recently enriched/attempted. Skipping.`);
      return;
    }

    await sql`UPDATE "Book" SET "lastEnrichedAt" = now() WHERE id = ${bookId}`;

    if (book.inventaireUri) {
      await enrichBookWithInventaireInternal(bookId, true);
      return;
    }

    const authorName = book.author?.name || 'Unknown';
    console.log(`[BookEnrichment/Discovery] Searching URI for "${book.title}" by "${authorName}"`);
    const uri = await findWorkUriByTitleAndAuthor(book.title, authorName);
    console.log(`[BookEnrichment/Discovery] URI search result: ${uri || 'None'}`);

    if (uri) {
      console.log(`[BookEnrichment] Book "${book.title}" matched with URI: ${uri}`);
      const conflictRows = await sql`SELECT id FROM "Book" WHERE "inventaireUri" = ${uri} LIMIT 1`;
      if (conflictRows.length > 0 && conflictRows[0].id !== bookId) {
        console.log(`[BookEnrichment] URI ${uri} already exists for book ID ${conflictRows[0].id}. Merging...`);
        await mergeBooks(bookId, conflictRows[0].id);
        await enrichBookWithInventaire(conflictRows[0].id);
        return;
      }
      console.log(`[BookEnrichment] Saved URI ${uri} for book ${bookId}. Starting detailed enrichment.`);
      await sql`UPDATE "Book" SET "inventaireUri" = ${uri} WHERE id = ${bookId}`;
      
      try {
        await enrichBookWithInventaireInternal(bookId, true);
      } catch (err) {
        console.error(`[BookEnrichment] Detailed enrichment failed for ${bookId}, but URI was saved.`, err);
      }
    } else {
      console.log(`[BookEnrichment] No match found for book: "${book.title}" by ${authorName}`);
    }
  } catch (e) {
    console.error(`[BookEnrichment/Discovery] Error for book ${bookId}:`, e);
  } finally {
    try {
      if (lockId) await releaseBookEnrichmentLock(bookId, lockId);
    } finally {
      bookEnrichmentQueue.delete(bookId);
    }
  }
};
