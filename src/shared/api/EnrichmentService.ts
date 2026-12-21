import { httpClient } from './HttpClient';
import { PrizeService } from './PrizeService';
import { enrichmentCoordinator } from './EnrichmentCoordinator';
import type { EnrichmentResult } from './EnrichmentCoordinator';
import type { SyncPrizeResult } from './PrizeService';

const SUCCESS_CACHE_MS = 5 * 60_000;

export const EnrichmentService = {
  syncPrizeMetadata(prizeUri: string): Promise<EnrichmentResult<SyncPrizeResult>> {
    return enrichmentCoordinator.run(
      `prize:${prizeUri}`,
      () => PrizeService.syncPrize({ prizeUri }),
      {
        successTtlMs: SUCCESS_CACHE_MS,
        shouldCache: result => !result.skipped,
      },
    );
  },

  enrichBookCover(bookId: number): Promise<EnrichmentResult<{ cover?: string | null }>> {
    return enrichmentCoordinator.run(
      `book-cover:${bookId}`,
      () => httpClient.post<{ cover?: string | null }>(`/books/${bookId}/enrich`, {}),
      { successTtlMs: SUCCESS_CACHE_MS },
    );
  },
};
