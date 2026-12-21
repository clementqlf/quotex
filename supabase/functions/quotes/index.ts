/**
 * Edge Function: /quotes
 * Handles: GET /quotes, POST /quotes, GET /quotes/:id, PATCH /quotes/:id,
 *          DELETE /quotes/:id, POST /quotes/:id/toggle-save, POST /quotes/:id/like
 */
// @ts-ignore deno
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { handleCors, json, error } from '../_shared/cors.ts';
import { sql } from '../_shared/db.ts';
import { getAuthUser, requireAuth } from '../_shared/auth.ts';
import { formatQuote } from '../_shared/formatters.ts';
import { enrichAuthorWithInventaire, findWorkUriByTitleAndAuthor, normalizeTitle, normalizeAuthorForComparison, compareAuthorNames, searchInventaireAuthors } from '../_shared/inventaire.ts';
import { discoverAndEnrichBook, enrichBookWithInventaire } from '../_shared/bookEnrichment.ts';
import { analyzeQuoteWithGroq, chatAboutQuoteWithGroq } from '../_shared/groq.ts';
import { matchAuthor, matchBook, AuthorMatchResult, BookMatchResult } from '../_shared/entityMatcher.ts';
import { waitUntil } from '../_shared/waitUntil.ts';

// ─── DB query helpers ─────────────────────────────────────────────────────────

async function updateQuoteThemes(quoteId: number, themes: string[]) {
  const cleanThemes = Array.from(new Set(themes.map(t => t.trim()).filter(Boolean)));
  
  // 1. Delete existing relations
  await sql`DELETE FROM "QuoteTheme" WHERE "quoteId" = ${quoteId}`;
  
  if (cleanThemes.length === 0) return;
  
  // 2. Ensure all themes exist in Theme table
  for (const t of cleanThemes) {
    await sql`
      INSERT INTO "Theme" ("name") 
      VALUES (${t}) 
      ON CONFLICT ("name") DO NOTHING
    `;
  }
  
  // 3. Fetch IDs of the themes
  const themeRows = await sql`
    SELECT id FROM "Theme" WHERE "name" = ANY(${cleanThemes})
  `;
  
  // 4. Link themes to the quote
  for (const row of themeRows) {
    await sql`
      INSERT INTO "QuoteTheme" ("quoteId", "themeId") 
      VALUES (${quoteId}, ${row.id})
      ON CONFLICT DO NOTHING
    `;
  }
}

async function fetchQuotes(userId: string | null, quoteId?: number) {
  const where = quoteId ? sql`AND q."id" = ${quoteId}` : sql``;

  // ✅ CORRECTION: Utiliser des JOINs au lieu de sous-requêtes pour éviter N+1
  const rows = await sql`
    SELECT
      q.*,
      row_to_json(u) as "user",
      row_to_json(a) as "author",
      row_to_json(b) as "book",
      COALESCE((
        SELECT json_agg(l) 
        FROM "Like" l 
        WHERE l."quoteId" = q.id AND l."userId" = ${userId}::uuid
      ), '[]'::json) as "likes",
      COALESCE((
        SELECT json_agg(json_build_object('userId', s."userId", 'quoteId', s."quoteId", 'addedAt', s."addedAt")) 
        FROM "UserQuote" s 
        WHERE s."quoteId" = q.id AND s."userId" = ${userId}::uuid
      ), '[]'::json) as "savedBy",
      COALESCE((
        SELECT s."addedAt" 
        FROM "UserQuote" s 
        WHERE s."quoteId" = q.id AND s."userId" = ${userId}::uuid
        LIMIT 1
      ), NULL) as "savedAt",
      COALESCE((
        SELECT json_agg(t.name)
        FROM "QuoteTheme" qt
        JOIN "Theme" t ON t.id = qt."themeId"
        WHERE qt."quoteId" = q.id
      ), '[]'::json) as "themes"
    FROM "Quote" q
    LEFT JOIN "Profile" u ON u.id = q."userId"
    LEFT JOIN "Author" a ON a."id" = q."authorId"
    LEFT JOIN "Book" b ON b."id" = q."bookId"
    WHERE (q."isPublic" = true OR q."userId" = ${userId}::uuid) ${where}
    ORDER BY COALESCE(
      (SELECT s."addedAt" FROM "UserQuote" s WHERE s."quoteId" = q.id AND s."userId" = ${userId}::uuid LIMIT 1),
      q."date"
    ) DESC
  `;

  // ✅ CORRECTION: Pour les UserBook, faire une requête séparée batch si userId existe
  if (userId && rows.length > 0) {
    const quoteIds = rows.map(r => r.id);
    const bookIds = rows
      .map(r => r.bookId ?? r.bookid)
      .filter((id: any) => id !== null && id !== undefined);
    
    if (bookIds.length > 0) {
      const userBooks = await sql`
        SELECT "bookId", json_agg(json_build_object('userId', ub."userId", 'bookId', ub."bookId", 'status', ub.status, 'addedAt', ub."addedAt", 'addedViaQuote', ub."addedViaQuote")) as users
        FROM "UserBook" ub
        WHERE ub."bookId" = ANY(${bookIds})
          AND ub."userId" = ${userId}::uuid
        GROUP BY "bookId"
      `;
      
      // Mapper les résultats users sur les rows
      const userBooksMap = new Map(userBooks.map((ub: any) => [ub.bookId, ub.users]));
      for (const r of rows) {
        const bookId = r.bookId ?? r.bookid;
        if (bookId && userBooksMap.has(bookId)) {
          if (r.book) {
            r.book.users = userBooksMap.get(bookId);
          } else {
            r.book = { users: userBooksMap.get(bookId) };
          }
        } else if (r.book) {
          r.book.users = [];
        }
      }
    }
  }

  // Resolve dynamic data (title, cover, author) for recommended books in blockData
  for (const r of rows) {
    let blockDataObj: Record<string, any> = {};
    if (r.blockData) {
      try {
        blockDataObj = typeof r.blockData === 'string' ? JSON.parse(r.blockData) : r.blockData;
      } catch (e) {
        continue;
      }
    }
    if (blockDataObj && blockDataObj.recommendedBooks && Array.isArray(blockDataObj.recommendedBooks) && blockDataObj.recommendedBooks.length > 0) {
      const bookIds = blockDataObj.recommendedBooks.map((b: any) => b.id).filter(Boolean);
      if (bookIds.length > 0) {
        try {
          const resolvedBooks = await sql`
            SELECT b.id, b.title, b.cover, a.name as "authorName"
            FROM "Book" b
            LEFT JOIN "Author" a ON a.id = b."authorId"
            WHERE b.id = ANY(${bookIds})
          `;
          blockDataObj.recommendedBooks = blockDataObj.recommendedBooks.map((b: any) => {
            const matched = resolvedBooks.find((rb: any) => Number(rb.id) === Number(b.id));
            return {
              ...b,
              title: matched?.title || b.title,
              cover: matched?.cover || null,
              author: matched?.authorName || b.author
            };
          });
          r.blockData = blockDataObj;
        } catch (err) {
          console.error('[Quotes] Failed to resolve recommended books in fetchQuotes:', err);
        }
      }
    }
  }

  return rows;
}

async function performQuoteAnalysis(quoteId: number) {
  try {
    const rows = await sql`
      SELECT q.id, q.text, q."blockData", a.name as "authorName", b.title as "bookTitle"
      FROM "Quote" q
      LEFT JOIN "Author" a ON a.id = q."authorId"
      LEFT JOIN "Book" b ON b.id = q."bookId"
      WHERE q.id = ${quoteId}
      LIMIT 1
    `;
    if (!rows.length) return;
    const q = rows[0];

    console.log(`[Quotes] Triggering Groq analysis for quote ID ${quoteId}...`);
    let result;
    try {
      result = await analyzeQuoteWithGroq(q.text, q.authorName || 'Inconnu', q.bookTitle || 'Inconnu');
    } catch (groqError) {
      console.error(`[Quotes] Groq analysis failed for quote ID ${quoteId}:`, groqError);
      // Use fallback analysis
      result = {
        isValid: true,
        interpretation: "Analyse indisponible.",
        theme: "Savoir & Vérité",
        recommendedBooks: []
      };
    }

    let blockDataObj: Record<string, any> = {};
    if (q.blockData) {
      try {
        blockDataObj = typeof q.blockData === 'string' ? JSON.parse(q.blockData) : q.blockData;
      } catch (e) {
        console.error('[Quotes] Error parsing blockData in performQuoteAnalysis:', e);
      }
    }

    // Enregistrer le statut de validité dans blockData
    blockDataObj.isValid = result.isValid;

    let recommendedBooks = result.isValid ? (result.recommendedBooks || []) : [];
    const enrichmentTasks: Array<{ type: 'book' | 'author'; id: number; skipDiscovery?: boolean }> = [];
    const authorNameToIdMap: Record<string, number> = {};
    const resolvedRecBooks = [];

    // Parse inline citations and merge them into the processing lists if valid
    if (result.isValid && result.interpretation) {
      // 1. Extract cited books: [[Livre:Titre|Auteur:Auteur]]
      const bookRegex = /\[\[Livre:([^|\]]+)\|Auteur:([^\]]+)\]\]/gi;
      let match;
      const extractedBooks: Array<{ title: string; author: string }> = [];
      while ((match = bookRegex.exec(result.interpretation)) !== null) {
        extractedBooks.push({ title: match[1].trim(), author: match[2].trim() });
      }

      // Merge extracted books into recommendedBooks (avoiding duplicates)
      for (const extBook of extractedBooks) {
        const normTitle = normalizeTitle(extBook.title);
        const exists = recommendedBooks.some((b: any) => b.title && normalizeTitle(b.title) === normTitle);
        if (!exists) {
          // Prepend cited books so they are processed and enriched
          recommendedBooks.unshift(extBook);
        }
      }

      // Limit recommendedBooks to a maximum of 7 to avoid UI layout overflow
      if (recommendedBooks.length > 7) {
        recommendedBooks = recommendedBooks.slice(0, 7);
      }
    }

    console.log(`[Quotes Analysis] AI validation status: ${result.isValid}. Processed books count: ${recommendedBooks.length}`);

    for (const recBook of recommendedBooks) {
      if (!recBook.title) {
        console.log(`[Quotes Analysis] Skipping recommended book due to missing title:`, JSON.stringify(recBook));
        continue;
      }
      const recTitle = recBook.title.trim();
      const recAuthor = recBook.author ? recBook.author.trim() : 'Auteur inconnu';
      console.log(`[Quotes Analysis] Processing recommended book: "${recTitle}" by "${recAuthor}"`);

      try {
        // Step 1: Find or create author record
        let authorRecord = null;
        if (recAuthor && recAuthor !== 'Auteur inconnu') {
          let authorRows = await sql`SELECT * FROM "Author" WHERE name = ${recAuthor} LIMIT 1`;
          if (!authorRows.length) {
            authorRows = await sql`
              INSERT INTO "Author" (name, "isEnriching") VALUES (${recAuthor}, true) RETURNING *
            `;
          }
          authorRecord = authorRows[0];

          // Queue author enrichment in background but WITHOUT works discovery
          // to prevent automatic enrichment of author's works for AI-recommended authors
          if (authorRecord && (!authorRecord.description || !authorRecord.inventaireUri)) {
            enrichmentTasks.push({ type: 'author', id: authorRecord.id, skipDiscovery: true });
          }
        }
        const authorIdVal = authorRecord ? authorRecord.id : null;
        if (authorRecord) {
          authorNameToIdMap[recAuthor.toLowerCase()] = authorRecord.id;
        }

        // Step 2: Try to find a local book match using normalized title comparison
        let bookRecord = null;
        let localMatchFound = false;

        if (authorIdVal) {
          // Fetch all books for this author to perform local normalized matching
          const localBooks = await sql`
            SELECT * FROM "Book" WHERE "authorId" = ${authorIdVal}
          `;
          const normRecTitle = normalizeTitle(recTitle);
          const matchedBook = localBooks.find((b: any) => normalizeTitle(b.title) === normRecTitle);
          if (matchedBook) {
            bookRecord = matchedBook;
            localMatchFound = true;
            console.log(`[Quotes Analysis] Local normalized title match found for "${recTitle}" → "${bookRecord.title}" (ID: ${bookRecord.id})`);
          }
        }

        // Step 3: If not matched locally, lookup on Inventaire.io
        if (!localMatchFound) {
          console.log(`[Quotes Analysis] No local match found for "${recTitle}" in database. Querying Inventaire.io...`);
          const uri = await findWorkUriByTitleAndAuthor(recTitle, recAuthor);
          if (!uri) {
            console.log(`[Quotes Analysis] Book "${recTitle}" by "${recAuthor}" was NOT found on Inventaire.io (search returned null). Skipping recommendation.`);
            continue; // FILTER OUT: Do not add or display if not found on Inventaire
          }
          console.log(`[Quotes Analysis] Book "${recTitle}" by "${recAuthor}" successfully matched on Inventaire.io with URI: "${uri}"`);

          // We got the URI from Inventaire. Check if we already have it in DB by URI
          const conflictRows = await sql`
            SELECT * FROM "Book" WHERE "inventaireUri" = ${uri} LIMIT 1
          `;
          if (conflictRows.length > 0) {
            bookRecord = conflictRows[0];
            console.log(`[Quotes] Inventaire URI match found in DB for "${recTitle}" (URI: ${uri}) → "${bookRecord.title}" (ID: ${bookRecord.id})`);
          } else {
            // It's a new book, but verified via Inventaire!
            const bookRows = await sql`
              INSERT INTO "Book" (title, "authorId", "inventaireUri", "isEnriching")
              VALUES (${recTitle}, ${authorIdVal}, ${uri}, true)
              ON CONFLICT ("inventaireUri") DO UPDATE
              SET "inventaireUri" = EXCLUDED."inventaireUri"
              RETURNING *
            `;
            bookRecord = bookRows[0];
            console.log(`[Quotes] Resolved verified book record for "${recTitle}" (URI: ${uri}) (ID: ${bookRecord.id})`);
          }
        }

        // Step 4: Queue enrichment for this book if details are missing
        if (bookRecord) {
          if (!bookRecord.cover || !bookRecord.description || !bookRecord.inventaireUri) {
            enrichmentTasks.push({ type: 'book', id: bookRecord.id });
          }

          resolvedRecBooks.push({
            id: bookRecord.id,
            title: bookRecord.title,
            author: recAuthor,
          });
        }

      } catch (err) {
        console.error(`[Quotes] Failed to process recommended book "${recTitle}":`, err);
      }
    }

    blockDataObj.recommendedBooks = resolvedRecBooks;

    // Process standalone cited authors (that were not already resolved in the recommendedBooks loop)
    if (result.isValid && result.interpretation) {
      const authorRegex = /\[\[Auteur:([^|\]]+)\]\]/gi;
      let match;
      while ((match = authorRegex.exec(result.interpretation)) !== null) {
        const citedAuthor = match[1].trim();
        const key = citedAuthor.toLowerCase();
        // If this author was not resolved during the recommendedBooks loop, resolve/create them now
        if (!authorNameToIdMap[key]) {
          try {
            console.log(`[Quotes Analysis] Processing standalone cited author: "${citedAuthor}"`);
            let authorRecord = await sql`SELECT * FROM "Author" WHERE name = ${citedAuthor} LIMIT 1`;
            if (!authorRecord.length) {
              const created = await sql`
                INSERT INTO "Author" (name, "isEnriching") VALUES (${citedAuthor}, true) RETURNING *
              `;
              authorRecord = created;
            }
            authorNameToIdMap[key] = authorRecord[0].id;
            if (authorRecord[0] && (!authorRecord[0].description || !authorRecord[0].inventaireUri)) {
              enrichmentTasks.push({ type: 'author', id: authorRecord[0].id, skipDiscovery: true });
            }
          } catch (authorErr) {
            console.error(`[Quotes] Failed to process standalone cited author "${citedAuthor}":`, authorErr);
          }
        }
      }
    }

    // Inject database IDs into prompt citation markup
    let finalInterpretation = result.interpretation || "";
    if (result.isValid && finalInterpretation) {
      // 1. Match and rewrite books: [[Livre:Titre du Livre|Auteur:Nom]] -> [[Livre:Titre du Livre|Id:bookId]]
      finalInterpretation = finalInterpretation.replace(/\[\[Livre:([^|\]]+)\|Auteur:([^\]]+)\]\]/gi, (_fullMatch, bookTitle, _authorName) => {
        const trimmedTitle = bookTitle.trim();
        const normTitle = normalizeTitle(trimmedTitle);
        const foundBook = resolvedRecBooks.find(b => normalizeTitle(b.title) === normTitle);
        if (foundBook) {
          return `[[Livre:${foundBook.title}|Id:${foundBook.id}]]`;
        }
        return trimmedTitle; // strip brackets if not found
      });

      // 2. Match and rewrite authors: [[Auteur:Nom de l'Auteur]] -> [[Auteur:Nom de l'Auteur|Id:authorId]]
      finalInterpretation = finalInterpretation.replace(/\[\[Auteur:([^\]|]+)\]\]/gi, (_fullMatch, authorName) => {
        const trimmedName = authorName.trim();
        const key = trimmedName.toLowerCase();
        const authorId = authorNameToIdMap[key];
        if (authorId) {
          return `[[Auteur:${trimmedName}|Id:${authorId}]]`;
        }
        // Fallback: fuzzy match on name keys
        const fuzzyKey = Object.keys(authorNameToIdMap).find(k => k.includes(key) || key.includes(k));
        if (fuzzyKey) {
          return `[[Auteur:${trimmedName}|Id:${authorNameToIdMap[fuzzyKey]}]]`;
        }
        return trimmedName; // strip brackets if not found
      });
    }

    await sql`
      UPDATE "Quote"
      SET 
        "aiInterpretation" = ${finalInterpretation},
        "theme" = COALESCE("theme", ${result.theme}),
        "blockData" = ${JSON.stringify(blockDataObj)}
      WHERE id = ${quoteId}
    `;
    console.log(`[Quotes] Successfully analyzed quote ID ${quoteId}`);

    // Trigger sequential background enrichment for all gathered books and authors
    if (enrichmentTasks.length > 0) {
      waitUntil((async () => {
        console.log(`[Quotes] Starting sequential background enrichment for ${enrichmentTasks.length} entities...`);
        for (const task of enrichmentTasks) {
          try {
            // Wait 500ms between enrichments to prevent rate limiting / resource spikes
            await new Promise(resolve => setTimeout(resolve, 500));
            if (task.type === 'book') {
              console.log(`[Quotes] Background enriching recommended book ID: ${task.id}`);
              await discoverAndEnrichBook(task.id);
            } else if (task.type === 'author') {
              console.log(`[Quotes] Background enriching recommended author ID: ${task.id}`);
              await enrichAuthorWithInventaire(task.id, undefined, undefined, task.skipDiscovery);
            }
          } catch (err) {
            console.error(`[Quotes] Background enrichment failed for ${task.type} ID ${task.id}:`, err);
          }
        }
        console.log('[Quotes] Sequential background enrichment finished.');
      })());
    }

  } catch (e) {
    console.error(`[Quotes] Background analysis failed for quote ID ${quoteId}:`, e);
  }
}


// ─── serve ────────────────────────────────────────────────────────────────────

serve(async (req: Request) => {
  const corsResp = handleCors(req);
  if (corsResp) return corsResp;

  const url = new URL(req.url);
  const path = url.pathname.replace(/^(?:\/functions\/v1)?\/quotes/, '') || '/';
  const parts = path.split('/').filter(Boolean);
  const idParam = parts[0] && !isNaN(Number(parts[0])) ? parseInt(parts[0]) : null;
  const subAction = parts[1];

  const user = await getAuthUser(req);
  const authUserId = user?.id ?? null;

  try {
    // GET /quotes
    if (req.method === 'GET' && !idParam) {
      const rows = await fetchQuotes(authUserId);
      return json(rows.map(q => formatQuote(q, authUserId ?? '')));
    }

    // GET /quotes/:id
    if (req.method === 'GET' && idParam && !subAction) {
      const rows = await fetchQuotes(authUserId, idParam);
      if (!rows.length) return error('Quote not found', 404);
      return json(formatQuote(rows[0], authUserId ?? ''));
    }

    // POST /quotes (create)
    if (req.method === 'POST' && !idParam) {
      const authUser = await requireAuth(req);
      if (authUser instanceof Response) return authUser;

      const { text, author, book, theme, themes, blockData, isPublic, idempotencyKey } = await req.json();
      if (!text) return error('Missing required field: text', 400);

      // --- Idempotency check ---
      // If the client sends a stable key (from OperationQueue op.id), check if this quote
      // was already created on a previous attempt. Return existing rather than inserting again.
      if (idempotencyKey) {
        const existing = await sql`
          SELECT id FROM "Quote" WHERE "idempotencyKey" = ${idempotencyKey} LIMIT 1
        `;
        if (existing.length > 0) {
          console.log(`[Quotes] Idempotency hit for key ${idempotencyKey}: returning existing quote ${existing[0].id}`);
          const existingRows = await fetchQuotes(authUser.id, existing[0].id);
          return json(formatQuote(existingRows[0], authUser.id));
        }
      }

      const isInvalidValue = (val?: string | null) => {
        if (!val || typeof val !== 'string') return true;
        const low = val.trim().toLowerCase();
        return low === '' || low === 'null' || low === 'auteur inconnu' || low === 'livre inconnu' || low.startsWith('unknown');
      };

      const hasAuthor = !isInvalidValue(author);
      const hasBook = !isInvalidValue(book);

      // Find or create author
      let authorRecord = null;
      if (hasAuthor) {
        const authorName = author.trim();
        
        // Step 1: Try exact match first
        let authorRows: Record<string, unknown>[] = await sql`SELECT * FROM "Author" WHERE name = ${authorName} LIMIT 1`;
        
        // Step 2: If no exact match, try fuzzy matching with all authors
        if (!authorRows.length) {
          const allAuthors = await sql`SELECT * FROM "Author"`;
          const matchedAuthor = allAuthors.find((a: any) => compareAuthorNames(a.name, authorName));
          if (matchedAuthor) {
            authorRows = [matchedAuthor];
          }
        }
        
        // Step 3: If still no match, search on Inventaire for the best matching author
        if (!authorRows.length) {
          console.log(`[Quotes] No local author match found for "${authorName}", searching Inventaire...`);
          const inventaireAuthors = await searchInventaireAuthors(authorName, 5);
          console.log(`[Quotes] Inventaire found ${inventaireAuthors.length} author matches`);
          
          if (inventaireAuthors.length > 0) {
            // Try to find an existing author with one of these URIs
            const bestMatch = inventaireAuthors[0];
            const existingWithUri = await sql`
              SELECT * FROM "Author" WHERE "inventaireUri" = ${bestMatch.uri} LIMIT 1
            `;
            
            if (existingWithUri.length > 0) {
              console.log(`[Quotes] Found existing author with URI ${bestMatch.uri}: ${existingWithUri[0].name}`);
              authorRows = existingWithUri;
            } else {
              // Create new author with the correct name from Inventaire
              const correctName = bestMatch.label || authorName;
              console.log(`[Quotes] Creating new author with Inventaire name: "${correctName}" (URI: ${bestMatch.uri})`);
              authorRows = await sql`
                INSERT INTO "Author" (name, "inventaireUri", "isEnriching") 
                VALUES (${correctName}, ${bestMatch.uri}, true) RETURNING *
              `;
            }
          } else {
            // Step 4: Fallback - create with input name
            console.log(`[Quotes] No Inventaire match, creating author with input name: "${authorName}"`);
            authorRows = await sql`
              INSERT INTO "Author" (name, "isEnriching") VALUES (${authorName}, true) RETURNING *
            `;
          }
        }
        
        authorRecord = authorRows[0];

        // Trigger enrichment if missing URI or description (or recently created) - skip works discovery
        if (!authorRecord.inventaireUri || !authorRecord.description) {
          console.log(`[Quotes] Triggering enrichment for author: ${authorRecord.name} (ID: ${authorRecord.id})`);
          // @ts-ignore deno
          if (typeof EdgeRuntime !== 'undefined') {
            // @ts-ignore deno
            waitUntil(enrichAuthorWithInventaire(authorRecord.id, undefined, undefined, true));
          }
        }
      }

      // Find or create book
      let bookRecord = null;
      if (hasBook) {
        const bookTitle = book.trim();
        const authorIdVal = authorRecord ? authorRecord.id : null;
        let bookRows;
        if (authorIdVal) {
          bookRows = await sql`
            SELECT * FROM "Book" WHERE title = ${bookTitle} AND "authorId" = ${authorIdVal} LIMIT 1
          `;
          
          // If no exact match, try fuzzy matching with normalized titles
          if (!bookRows.length) {
            const authorBooks = await sql`SELECT * FROM "Book" WHERE "authorId" = ${authorIdVal}`;
            const normInputTitle = normalizeTitle(bookTitle);
            const matchedBook = authorBooks.find((b: any) => normalizeTitle(b.title) === normInputTitle);
            if (matchedBook) {
              bookRows = [matchedBook];
            }
          }
        } else {
          bookRows = await sql`
            SELECT * FROM "Book" WHERE title = ${bookTitle} AND "authorId" IS NULL LIMIT 1
          `;
        }
        if (!bookRows.length) {
          // Step 4: If still no match and we have an author, search on Inventaire
          if (authorRecord?.inventaireUri) {
            console.log(`[Quotes] No local book match found for "${bookTitle}" by author ${authorRecord.name}, searching Inventaire...`);
            const uri = await findWorkUriByTitleAndAuthor(bookTitle, authorRecord.name);
            
            if (uri) {
              console.log(`[Quotes] Found Inventaire URI for book: ${uri}`);
              // Check if a book with this URI already exists
              const existingWithUri = await sql`
                SELECT * FROM "Book" WHERE "inventaireUri" = ${uri} LIMIT 1
              `;
              
              if (existingWithUri.length > 0) {
                console.log(`[Quotes] Found existing book with URI ${uri}: ${existingWithUri[0].title}`);
                bookRows = existingWithUri;
              } else {
                // Create new book with the URI from Inventaire
                console.log(`[Quotes] Creating new book with Inventaire URI: ${uri}`);
                bookRows = await sql`
                  INSERT INTO "Book" (title, "authorId", "inventaireUri", "isEnriching")
                  VALUES (${bookTitle}, ${authorIdVal}, ${uri}, true)
                  ON CONFLICT ("inventaireUri") DO UPDATE
                  SET "inventaireUri" = EXCLUDED."inventaireUri"
                  RETURNING *
                `;
                // Trigger enrichment in background - modal closes immediately
                waitUntil(enrichBookWithInventaire(bookRows[0].id));
              }
            } else {
              // Step 5: Fallback - create with input title
              console.log(`[Quotes] No Inventaire match, creating book with input title: "${bookTitle}"`);
              bookRows = await sql`
                INSERT INTO "Book" (title, "authorId", "isEnriching")
                VALUES (${bookTitle}, ${authorIdVal}, true) RETURNING *
              `;
              // Trigger discovery for this new book without URI
              waitUntil(discoverAndEnrichBook(bookRows[0].id));
            }
          } else {
            // No author URI, just create with input title
            bookRows = await sql`
              INSERT INTO "Book" (title, "authorId", "isEnriching")
              VALUES (${bookTitle}, ${authorIdVal}, true) RETURNING *
            `;
            // Trigger discovery for this new book without URI
            waitUntil(discoverAndEnrichBook(bookRows[0].id));
          }
        }
        bookRecord = bookRows[0];

        // For existing books (not newly created in this flow), trigger enrichment if needed
        // Note: Newly created books already have their enrichment triggered immediately above
        // We only need to handle the case where we found an existing book
        const isNewlyCreated = bookRows.length === 1 && bookRows[0].isEnriching === true;
        
        if (!isNewlyCreated) {
          // This is an existing book, trigger enrichment if needed
          if (!bookRecord.inventaireUri) {
            console.log(`[Quotes] Triggering discovery/enrichment for existing book: ${bookRecord.title} (ID: ${bookRecord.id})`);
            // @ts-ignore deno
            if (typeof EdgeRuntime !== 'undefined') {
              // @ts-ignore deno
              waitUntil(discoverAndEnrichBook(bookRecord.id));
            }
          } else if (!bookRecord.description) {
            console.log(`[Quotes] Triggering enrichment for existing book with URI: ${bookRecord.title} (ID: ${bookRecord.id})`);
            // @ts-ignore deno
            if (typeof EdgeRuntime !== 'undefined') {
              // @ts-ignore deno
              waitUntil(enrichBookWithInventaire(bookRecord.id));
            }
          }
        }

        // Add to user library
        await sql`
          INSERT INTO "UserBook" ("userId", "bookId", status, "addedViaQuote", "addedAt")
          VALUES (${authUser.id}, ${bookRecord.id}, 'READING', true, now())
          ON CONFLICT ("userId", "bookId") 
          DO UPDATE SET status = COALESCE("UserBook".status, EXCLUDED.status)
        `;
      }

      // Create quote
      const authorIdToInsert = authorRecord ? authorRecord.id : null;
      const bookIdToInsert = bookRecord ? bookRecord.id : null;

      // Extract themes, fallback to [theme] or additionalThemes
      let finalThemes: string[] = [];
      if (Array.isArray(themes)) {
        finalThemes = themes;
      } else if (theme) {
        finalThemes = [theme];
      }
      if (blockData?.additionalThemes && Array.isArray(blockData.additionalThemes)) {
        finalThemes = [...finalThemes, ...blockData.additionalThemes];
      }
      finalThemes = Array.from(new Set(finalThemes.map(t => t.trim()).filter(Boolean)));
      
      const themeToInsert = finalThemes[0] || null;

      const quoteRows = await sql`
        INSERT INTO "Quote" ("text", "date", "authorId", "bookId", "userId", "theme", "likesCount", "blockData", "isPublic", "idempotencyKey")
        VALUES (${text}, now(), ${authorIdToInsert}, ${bookIdToInsert}, ${authUser.id}, ${themeToInsert}, 0, ${blockData ? JSON.stringify(blockData) : null}, ${isPublic !== false}, ${idempotencyKey || null})
        RETURNING *
      `;
      const newQuoteId = quoteRows[0].id;

      if (finalThemes.length > 0) {
        await updateQuoteThemes(newQuoteId, finalThemes);
      }

      // Background AI analysis
      // @ts-ignore deno
      if (typeof EdgeRuntime !== 'undefined') {
        // @ts-ignore deno
        waitUntil(performQuoteAnalysis(newQuoteId));
      }

      const fullQuoteRows = await fetchQuotes(authUser.id, newQuoteId);
      return json(formatQuote(fullQuoteRows[0], authUser.id));
    }


    // POST /quotes/:id/analyze (trigger AI interpretation manually)
    if (req.method === 'POST' && idParam && subAction === 'analyze') {
      const authUser = await requireAuth(req);
      if (authUser instanceof Response) return authUser;

      await performQuoteAnalysis(idParam);

      const updatedRows = await fetchQuotes(authUser.id, idParam);
      return json(formatQuote(updatedRows[0], authUser.id));
    }

    // POST /quotes/:id/chat
    if (req.method === 'POST' && idParam && subAction === 'chat') {
      const authUser = await requireAuth(req);
      if (authUser instanceof Response) return authUser;

      const { messages } = await req.json();
      if (!messages || !Array.isArray(messages)) return error('Missing or invalid messages parameter', 400);

      const rows = await sql`
        SELECT q.id, q.text, a.name as "authorName", b.title as "bookTitle", q."aiInterpretation", q."blockData"
        FROM "Quote" q
        LEFT JOIN "Author" a ON a.id = q."authorId"
        LEFT JOIN "Book" b ON b.id = q."bookId"
        WHERE q.id = ${idParam}
          AND (q."isPublic" = true OR q."userId" = ${authUser.id}::uuid)
        LIMIT 1
      `;
      if (!rows.length) return error('Quote not found', 404);
      const q = rows[0];

      const responseText = await chatAboutQuoteWithGroq(
        q.text,
        q.authorName || 'Inconnu',
        q.bookTitle || 'Inconnu',
        q.aiInterpretation || '',
        messages
      );

      // Save updated chat history in the JSON blockData field
      let blockDataObj: Record<string, any> = {};
      if (q.blockData) {
        try {
          blockDataObj = typeof q.blockData === 'string' ? JSON.parse(q.blockData) : q.blockData;
        } catch (e) {
          console.error('[Quotes Edge Function] Error parsing blockData:', e);
        }
      }

      const updatedHistory = [...messages, { role: 'model', content: responseText }];
      blockDataObj.chatHistory = updatedHistory;

      await sql`
        UPDATE "Quote"
        SET "blockData" = ${JSON.stringify(blockDataObj)}
        WHERE "id" = ${idParam}
      `;

      return json({ response: responseText });
    }


    // POST /quotes/:id/toggle-save
    if (req.method === 'POST' && idParam && subAction === 'toggle-save') {
      const authUser = await requireAuth(req);
      if (authUser instanceof Response) return authUser;

      // Check that the quote exists on the server before trying to save it
      const quoteExists = await sql`SELECT 1 FROM "Quote" WHERE id = ${idParam} LIMIT 1`;
      if (!quoteExists.length) {
        return error('Quote not found on server', 404);
      }

      const existing = await sql`
        SELECT 1, "addedAt" FROM "UserQuote" WHERE "userId" = ${authUser.id} AND "quoteId" = ${idParam} LIMIT 1
      `;
      if (existing.length) {
        const deleted = await sql`DELETE FROM "UserQuote" WHERE "userId" = ${authUser.id} AND "quoteId" = ${idParam} RETURNING "addedAt"`;
        return json({ isSaved: false, savedAt: deleted[0]?.addedAt || null });
      } else {
        const inserted = await sql`INSERT INTO "UserQuote" ("userId", "quoteId", "addedAt") VALUES (${authUser.id}, ${idParam}, now()) RETURNING "addedAt"`;
        return json({ isSaved: true, savedAt: inserted[0].addedAt });
      }
    }

    // POST /quotes/:id/like
    if (req.method === 'POST' && idParam && subAction === 'like') {
      const authUser = await requireAuth(req);
      if (authUser instanceof Response) return authUser;

      // Check that the quote exists on the server before trying to like it
      const quoteExists = await sql`SELECT 1 FROM "Quote" WHERE id = ${idParam} LIMIT 1`;
      if (!quoteExists.length) {
        return error('Quote not found on server', 404);
      }

      const existing = await sql`
        SELECT 1 FROM "Like" WHERE "userId" = ${authUser.id} AND "quoteId" = ${idParam} LIMIT 1
      `;
      if (existing.length) {
        await sql`DELETE FROM "Like" WHERE "userId" = ${authUser.id} AND "quoteId" = ${idParam}`;
        // Note: likesCount is automatically decremented by the DB trigger trg_like_delete_update_quote
        return json({ isLiked: false });
      } else {
        await sql`INSERT INTO "Like" ("userId", "quoteId", "createdAt") VALUES (${authUser.id}, ${idParam}, now())`;
        // Note: likesCount is automatically incremented by the DB trigger trg_like_insert_update_quote
        return json({ isLiked: true });
      }
    }

    // GET /quotes/:id/likes or /quotes/:id/likers
    if (req.method === 'GET' && idParam && (subAction === 'likes' || subAction === 'likers')) {
      const likers = await sql`
        SELECT p.id, p.name, p.username, p.image
        FROM "Like" l
        JOIN "Profile" p ON p.id = l."userId"
        WHERE l."quoteId" = ${idParam}
        ORDER BY l."createdAt" DESC
      `;
      return json(likers);
    }

    // PATCH /quotes/:id
    if (req.method === 'PATCH' && idParam && !subAction) {
      const authUser = await requireAuth(req);
      if (authUser instanceof Response) return authUser;

      const { text, author, book, theme, themes, blockData, isPublic } = await req.json();
      const existingRows = await sql`
        SELECT q.*, row_to_json(a) as author, row_to_json(b) as book,
               (SELECT row_to_json(u_row) FROM (SELECT u.id, u.username, u.name, u.image FROM "Profile" u WHERE u.id = q."userId") u_row) as "user"
        FROM "Quote" q
        LEFT JOIN "Author" a ON a.id = q."authorId"
        LEFT JOIN "Book" b ON b.id = q."bookId"
        WHERE q.id = ${idParam} LIMIT 1
      `;
      if (!existingRows.length) return error('Quote not found', 404);
      const existing = existingRows[0];

      // Verify ownership
      if (existing.userId !== authUser.id && existing.userid !== authUser.id) {
        return error('Unauthorized', 403);
      }

      let authorId = existing.authorId ?? existing.authorid;
      let bookId = existing.bookId ?? existing.bookid;

      // 1. Resolve Author
      if (author !== undefined) {
        if (author === null || (typeof author === 'string' && (author.trim() === '' || author.trim() === 'Auteur inconnu'))) {
          authorId = null;
        } else if (typeof author === 'string') {
          const trimmedAuthor = author.trim();
          const existingAuthorName = (existing.author as any)?.name;
          if (trimmedAuthor !== existingAuthorName) {
            let aRows: Record<string, unknown>[] = await sql`SELECT id, name FROM "Author" WHERE name = ${trimmedAuthor} LIMIT 1`;
            
            // If no exact match, try fuzzy matching
            if (!aRows.length) {
              const allAuthors = await sql`SELECT id, name FROM "Author"`;
              const matchedAuthor = allAuthors.find((a: any) => compareAuthorNames(a.name, trimmedAuthor));
              if (matchedAuthor) {
                aRows = [matchedAuthor];
              }
            }
            
            // If still no match, search on Inventaire
            if (!aRows.length) {
              console.log(`[Quotes PATCH] No local author match found for "${trimmedAuthor}", searching Inventaire...`);
              const inventaireAuthors = await searchInventaireAuthors(trimmedAuthor, 5);
              console.log(`[Quotes PATCH] Inventaire found ${inventaireAuthors.length} author matches`);
              
              if (inventaireAuthors.length > 0) {
                const bestMatch = inventaireAuthors[0];
                const existingWithUri = await sql`
                  SELECT id, name FROM "Author" WHERE "inventaireUri" = ${bestMatch.uri} LIMIT 1
                `;
                
                if (existingWithUri.length > 0) {
                  console.log(`[Quotes PATCH] Found existing author with URI ${bestMatch.uri}: ${existingWithUri[0].name}`);
                  aRows = existingWithUri;
                } else {
                  const correctName = bestMatch.label || trimmedAuthor;
                  console.log(`[Quotes PATCH] Creating new author with Inventaire name: "${correctName}" (URI: ${bestMatch.uri})`);
                  aRows = await sql`
                    INSERT INTO "Author" (name, "inventaireUri", "isEnriching") 
                    VALUES (${correctName}, ${bestMatch.uri}, true) RETURNING id
                  `;
                  // @ts-ignore deno
                  waitUntil(enrichAuthorWithInventaire(aRows[0].id, undefined, undefined, true));
                }
              } else {
                // Fallback - create with input name
                console.log(`[Quotes PATCH] No Inventaire match, creating author with input name: "${trimmedAuthor}"`);
                aRows = await sql`INSERT INTO "Author" (name, "isEnriching") VALUES (${trimmedAuthor}, true) RETURNING id`;
                // @ts-ignore deno
                waitUntil(enrichAuthorWithInventaire(aRows[0].id, undefined, undefined, true));
              }
            } else {
              // @ts-ignore deno
              waitUntil(enrichAuthorWithInventaire(aRows[0].id, undefined, undefined, true));
            }
            authorId = aRows[0].id;
          }
        }
      }

      // 2. Resolve Book
      if (book !== undefined) {
        if (book === null || (typeof book === 'string' && (book.trim() === '' || book.trim() === 'Livre inconnu'))) {
          bookId = null;
        } else if (typeof book === 'string') {
          const newBookTitle = book.trim();
          const authorIdVal = authorId;
          let bRows;
          if (authorIdVal) {
            bRows = await sql`SELECT id, title FROM "Book" WHERE title = ${newBookTitle} AND "authorId" = ${authorIdVal} LIMIT 1`;
            
            // If no exact match, try fuzzy matching with normalized titles
            if (!bRows.length) {
              const authorBooks = await sql`SELECT id, title FROM "Book" WHERE "authorId" = ${authorIdVal}`;
              const normInputTitle = normalizeTitle(newBookTitle);
              const matchedBook = authorBooks.find((b: any) => normalizeTitle(b.title) === normInputTitle);
              if (matchedBook) {
                bRows = [matchedBook];
              }
            }
            
            // If still no match, search on Inventaire
            if (!bRows.length) {
              console.log(`[Quotes PATCH] No local book match for "${newBookTitle}", searching Inventaire...`);
              // We need the author name for Inventaire search
              const authorNameForSearch = (existing.author as any)?.name || (authorIdVal ? (await sql`SELECT name FROM "Author" WHERE id = ${authorIdVal} LIMIT 1`)[0]?.name : null);
              if (authorNameForSearch) {
                const uri = await findWorkUriByTitleAndAuthor(newBookTitle, authorNameForSearch);
                if (uri) {
                  const existingWithUri = await sql`SELECT id, title FROM "Book" WHERE "inventaireUri" = ${uri} LIMIT 1`;
                  if (existingWithUri.length > 0) {
                    bRows = existingWithUri;
                  } else {
                    bRows = await sql`
                      INSERT INTO "Book" (title, "authorId", "inventaireUri", "isEnriching")
                      VALUES (${newBookTitle}, ${authorIdVal}, ${uri}, true)
                      ON CONFLICT ("inventaireUri") DO UPDATE
                      SET "inventaireUri" = EXCLUDED."inventaireUri"
                      RETURNING id
                    `;
                  }
                }
              }
            }
            
            if (!bRows.length) {
              bRows = await sql`INSERT INTO "Book" (title, "authorId", "isEnriching") VALUES (${newBookTitle}, ${authorIdVal}, true) RETURNING id`;
            }
          } else {
            bRows = await sql`SELECT id FROM "Book" WHERE title = ${newBookTitle} AND "authorId" IS NULL LIMIT 1`;
            if (!bRows.length) {
              bRows = await sql`INSERT INTO "Book" (title, "authorId", "isEnriching") VALUES (${newBookTitle}, ${authorIdVal}, true) RETURNING id`;
              // @ts-ignore deno
              waitUntil(discoverAndEnrichBook(bRows[0].id));
            }
          }
          bookId = bRows[0].id;
        }
      } else {
        // book is undefined, but authorId might have changed
        const currentBookTitle = (existing.book as any)?.title;
        if (currentBookTitle && authorId !== (existing.authorId ?? existing.authorid)) {
          let bRows;
          if (authorId) {
            bRows = await sql`SELECT id, title FROM "Book" WHERE title = ${currentBookTitle} AND "authorId" = ${authorId} LIMIT 1`;
            
            // If no exact match, try fuzzy matching
            if (!bRows.length) {
              const authorBooks = await sql`SELECT id, title FROM "Book" WHERE "authorId" = ${authorId}`;
              const normInputTitle = normalizeTitle(currentBookTitle);
              const matchedBook = authorBooks.find((b: any) => normalizeTitle(b.title) === normInputTitle);
              if (matchedBook) {
                bRows = [matchedBook];
              }
            }
            
            // If still no match, search on Inventaire
            if (!bRows.length) {
              const authorNameForSearch = (await sql`SELECT name FROM "Author" WHERE id = ${authorId} LIMIT 1`)[0]?.name;
              if (authorNameForSearch) {
                const uri = await findWorkUriByTitleAndAuthor(currentBookTitle, authorNameForSearch);
                if (uri) {
                  const existingWithUri = await sql`SELECT id, title FROM "Book" WHERE "inventaireUri" = ${uri} LIMIT 1`;
                  if (existingWithUri.length > 0) {
                    bRows = existingWithUri;
                  } else {
                    bRows = await sql`
                      INSERT INTO "Book" (title, "authorId", "inventaireUri", "isEnriching")
                      VALUES (${currentBookTitle}, ${authorId}, ${uri}, true)
                      ON CONFLICT ("inventaireUri") DO UPDATE
                      SET "inventaireUri" = EXCLUDED."inventaireUri"
                      RETURNING id
                    `;
                  }
                }
              }
            }
            
            if (!bRows.length) {
              bRows = await sql`INSERT INTO "Book" (title, "authorId", "isEnriching") VALUES (${currentBookTitle}, ${authorId}, true) RETURNING id`;
              // @ts-ignore deno
              waitUntil(discoverAndEnrichBook(bRows[0].id));
            }
          } else {
            bRows = await sql`SELECT id FROM "Book" WHERE title = ${currentBookTitle} AND "authorId" IS NULL LIMIT 1`;
            if (!bRows.length) {
              bRows = await sql`INSERT INTO "Book" (title, "authorId", "isEnriching") VALUES (${currentBookTitle}, ${authorId}, true) RETURNING id`;
              // @ts-ignore deno
              waitUntil(discoverAndEnrichBook(bRows[0].id));
            }
          }
          bookId = bRows[0].id;
        }
      }
      // Handle UserBook cleanup for old book and insertion/upsert for new book
      const oldBookId = existing.bookId ?? existing.bookid;
      if (oldBookId && String(oldBookId) !== (bookId ? String(bookId) : '')) {
        const otherQuotes = await sql`
          SELECT 1 FROM "Quote"
          WHERE "userId" = ${authUser.id}
            AND "bookId" = ${oldBookId}
            AND "id" != ${idParam}
          LIMIT 1
        `;
        if (otherQuotes.length === 0) {
          await sql`
            DELETE FROM "UserBook"
            WHERE "userId" = ${authUser.id}
              AND "bookId" = ${oldBookId}
              AND "addedViaQuote" = true
          `;
        }
      }

      if (bookId) {
        await sql`
          INSERT INTO "UserBook" ("userId", "bookId", status, "addedViaQuote", "addedAt")
          VALUES (${authUser.id}, ${bookId}, 'READING', true, now())
          ON CONFLICT ("userId", "bookId") 
          DO UPDATE SET status = COALESCE("UserBook".status, EXCLUDED.status)
        `;
      }

      // 3. Update the Quote

      let finalThemes: string[] | undefined = undefined;
      let themeToUpdate: string | null | undefined = undefined;
      
      if (themes !== undefined || theme !== undefined || (blockData !== undefined && blockData?.additionalThemes !== undefined)) {
        if (Array.isArray(themes)) {
          finalThemes = themes;
        } else {
          const currentTheme = theme !== undefined ? theme : existing.theme;
          let currentBlockData = blockData !== undefined ? blockData : existing.blockData;
          if (typeof currentBlockData === 'string') {
            try {
              currentBlockData = JSON.parse(currentBlockData);
            } catch (e) {
              currentBlockData = {};
            }
          }
          const currentAdditional = currentBlockData?.additionalThemes || [];
          
          finalThemes = [];
          if (currentTheme) finalThemes.push(currentTheme);
          if (Array.isArray(currentAdditional)) finalThemes.push(...currentAdditional);
        }
        
        finalThemes = Array.from(new Set(finalThemes.map(t => t.trim()).filter(Boolean)));
        themeToUpdate = finalThemes[0] || null;
      }

      console.log('[DEBUG PATCH]', {
        text: text !== undefined ? text : existing.text,
        theme: themeToUpdate !== undefined ? themeToUpdate : existing.theme,
        authorId,
        bookId,
        blockData: blockData !== undefined ? blockData : existing.blockData,
        existingBlockData: existing.blockData,
        existingText: existing.text,
        existingTheme: existing.theme,
        existingAuthorId: existing.authorId,
        existingAuthorid: existing.authorid,
        existingBookId: existing.bookId,
        existingBookid: existing.bookid
      });

      await sql`
        UPDATE "Quote" SET
          "text" = ${text !== undefined ? text : (existing.text ?? null)},
          "theme" = ${themeToUpdate !== undefined ? themeToUpdate : (existing.theme ?? null)},
          "authorId" = ${authorId ?? null},
          "bookId" = ${bookId ?? null},
          "blockData" = ${blockData !== undefined ? (blockData ? JSON.stringify(blockData) : null) : (existing.blockData ?? null)},
          "isPublic" = ${isPublic !== undefined ? isPublic : (existing.isPublic ?? true)}
        WHERE "id" = ${idParam}
      `;

      if (finalThemes !== undefined) {
        await updateQuoteThemes(idParam, finalThemes);
      }

      const updatedRows = await fetchQuotes(authUser.id, idParam);
      return json(formatQuote(updatedRows[0], authUser.id));
    }

    // DELETE /quotes/:id
    if (req.method === 'DELETE' && idParam && !subAction) {
      const authUser = await requireAuth(req);
      if (authUser instanceof Response) return authUser;

      // Get the quote details to check ownership and associated book
      const quoteRows = await sql`
        SELECT "userId", "bookId" FROM "Quote" WHERE id = ${idParam} LIMIT 1
      `;
      if (quoteRows.length === 0) {
        return error('Quote not found', 404);
      }

      const quoteOwnerId = quoteRows[0].userId ?? quoteRows[0].userid;
      const quoteBookId = quoteRows[0].bookId ?? quoteRows[0].bookid;

      if (quoteOwnerId === authUser.id) {
        // User is the owner: delete the quote itself (cascades to UserQuote & Like)
        await sql`DELETE FROM "Quote" WHERE id = ${idParam}`;
      } else {
        // User is not the owner: check if they have it saved and delete the link
        const savedRows = await sql`
          SELECT 1 FROM "UserQuote" WHERE "userId" = ${authUser.id} AND "quoteId" = ${idParam} LIMIT 1
        `;
        if (savedRows.length === 0) {
          return error('Unauthorized or quote not saved', 403);
        }
        await sql`DELETE FROM "UserQuote" WHERE "userId" = ${authUser.id} AND "quoteId" = ${idParam}`;
      }

      // Cleanup associated book from library if added via quote and no other quotes reference it
      if (quoteBookId) {
        const otherQuotes = await sql`
          SELECT 1 FROM "Quote" q
          WHERE q."bookId" = ${quoteBookId}
            AND q.id != ${idParam}
            AND (
              q."userId" = ${authUser.id}
              OR EXISTS (
                SELECT 1 FROM "UserQuote" uq
                WHERE uq."quoteId" = q.id
                  AND uq."userId" = ${authUser.id}
              )
            )
          LIMIT 1
        `;
        if (otherQuotes.length === 0) {
          await sql`
            DELETE FROM "UserBook"
            WHERE "userId" = ${authUser.id}
              AND "bookId" = ${quoteBookId}
              AND "addedViaQuote" = true
          `;
        }
      }

      return json({ success: true });
    }

    return error('Not found', 404);
  } catch (e: any) {
    console.error('[quotes]', e);
    return error(`Internal server error: ${e.message || 'Unknown error'}`, 500);
  }
});
