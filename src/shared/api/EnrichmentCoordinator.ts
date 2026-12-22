export type EnrichmentResult<T> =
  | { status: 'completed' | 'deduplicated' | 'cached'; data: T }
  | { status: 'cooldown' };

export interface EnrichmentPolicy<T = unknown> {
  successTtlMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  failureCooldownMs?: number;
  maxFailureCooldownMs?: number;
  shouldCache?: (data: T) => boolean;
}

interface CachedResult {
  expiresAt: number;
  data: unknown;
}

interface FailedRequest {
  expiresAt: number;
  removeAt: number;
  consecutiveFailures: number;
}

const HTTP_TOO_MANY_REQUESTS = 429;
const DEFAULT_FAILURE_COOLDOWN_MS = 30_000;
const FAILURE_STATE_RETENTION_MS = 24 * 60 * 60_000;

const isRetryable = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  if (/timeout|timed out|expirée/i.test(message)) return true;
  if (/cancel|abort/i.test(message)) return false;

  const errorDetails = error as { status?: number; context?: { status?: number } } | null;
  const status = errorDetails?.status ?? errorDetails?.context?.status;
  if (typeof status === 'number') return status === HTTP_TOO_MANY_REQUESTS || status >= 500;

  const httpStatus = message.match(/HTTP Error (\d{3})/i)?.[1];
  if (httpStatus) {
    const code = Number(httpStatus);
    return code === HTTP_TOO_MANY_REQUESTS || code >= 500;
  }

  return /network|fetch failed|temporarily unavailable/i.test(message);
};

const delay = (milliseconds: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, milliseconds));

export class EnrichmentCoordinator {
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly successful = new Map<string, CachedResult>();
  private readonly failed = new Map<string, FailedRequest>();

  async run<T>(
    key: string,
    operation: () => Promise<T>,
    policy: EnrichmentPolicy<T> = {},
  ): Promise<EnrichmentResult<T>> {
    const now = Date.now();
    this.removeExpired(now);

    const cached = this.successful.get(key);
    if (cached) return { status: 'cached', data: cached.data as T };

    const activeRequest = this.inFlight.get(key);
    if (activeRequest) {
      return { status: 'deduplicated', data: await activeRequest as T };
    }

    const previousFailure = this.failed.get(key);
    if (previousFailure && previousFailure.expiresAt > now) return { status: 'cooldown' };

    const request = this.execute(operation, policy);
    this.inFlight.set(key, request);

    try {
      const data = await request;
      const successTtlMs = policy.successTtlMs ?? 5 * 60_000;
      if (successTtlMs > 0 && policy.shouldCache?.(data) !== false) {
        this.successful.set(key, { data, expiresAt: Date.now() + successTtlMs });
      }
      this.failed.delete(key);
      return { status: 'completed', data };
    } catch (error) {
      const previousFailures = this.failed.get(key)?.consecutiveFailures ?? 0;
      const failureCooldownMs = policy.failureCooldownMs ?? DEFAULT_FAILURE_COOLDOWN_MS;
      const maxFailureCooldownMs = policy.maxFailureCooldownMs ?? 5 * 60_000;
      const cooldownMs = Math.min(
        failureCooldownMs * 2 ** previousFailures,
        maxFailureCooldownMs,
      );
      this.failed.set(key, {
        expiresAt: Date.now() + cooldownMs,
        removeAt: Date.now() + FAILURE_STATE_RETENTION_MS,
        consecutiveFailures: previousFailures + 1,
      });
      throw error;
    } finally {
      if (this.inFlight.get(key) === request) this.inFlight.delete(key);
    }
  }

  private async execute<T>(
    operation: () => Promise<T>,
    policy: EnrichmentPolicy<T>,
  ): Promise<T> {
    const maxRetries = policy.maxRetries ?? 2;
    const retryDelayMs = policy.retryDelayMs ?? 400;

    for (let attempt = 0; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        if (attempt >= maxRetries || !isRetryable(error)) throw error;
        const waitMs = retryDelayMs * 2 ** attempt;
        if (waitMs > 0) await delay(waitMs);
      }
    }
  }

  private removeExpired(now: number): void {
    for (const [key, result] of this.successful) {
      if (result.expiresAt <= now) this.successful.delete(key);
    }
    for (const [key, failure] of this.failed) {
      if (failure.removeAt <= now) this.failed.delete(key);
    }
  }
}

export const enrichmentCoordinator = new EnrichmentCoordinator();
