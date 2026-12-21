import { EnrichmentCoordinator } from './EnrichmentCoordinator';

describe('EnrichmentCoordinator', () => {
  it('coalesces concurrent requests and caches successful results briefly', async () => {
    const coordinator = new EnrichmentCoordinator();
    let resolveOperation!: (value: string) => void;
    const operation = jest.fn(
      () => new Promise<string>(resolve => { resolveOperation = resolve; }),
    );

    const firstRequest = coordinator.run('book:1', operation);
    const duplicateRequest = coordinator.run('book:1', operation);
    resolveOperation('cover');

    await expect(firstRequest).resolves.toEqual({ status: 'completed', data: 'cover' });
    await expect(duplicateRequest).resolves.toEqual({ status: 'deduplicated', data: 'cover' });
    await expect(coordinator.run('book:1', operation)).resolves.toEqual({
      status: 'cached',
      data: 'cover',
    });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('retries transient errors and suppresses requests during the failure cooldown', async () => {
    const coordinator = new EnrichmentCoordinator();
    const operation = jest.fn().mockRejectedValue(new Error('HTTP Error 500'));
    const policy = {
      maxRetries: 1,
      retryDelayMs: 0,
      failureCooldownMs: 10_000,
      maxFailureCooldownMs: 10_000,
    };

    jest.useFakeTimers();
    jest.setSystemTime(0);
    try {
      await expect(coordinator.run('prize:wd:Q1', operation, policy))
        .rejects.toThrow('HTTP Error 500');

      await expect(coordinator.run('prize:wd:Q1', operation, policy))
        .resolves.toEqual({ status: 'cooldown' });
      expect(operation).toHaveBeenCalledTimes(2);

      jest.setSystemTime(10_000 + 1);
      await expect(coordinator.run('prize:wd:Q1', operation, policy))
        .rejects.toThrow('HTTP Error 500');
      expect(operation).toHaveBeenCalledTimes(4);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not retry canceled requests', async () => {
    const coordinator = new EnrichmentCoordinator();
    const operation = jest.fn().mockRejectedValue(new Error('Fetch request canceled'));

    await expect(coordinator.run('book:2', operation, { retryDelayMs: 0 }))
      .rejects.toThrow('Fetch request canceled');

    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('does not cache server-side skipped results', async () => {
    const coordinator = new EnrichmentCoordinator();
    const operation = jest.fn(async () => ({ skipped: true }));

    await coordinator.run('prize:wd:Q2', operation, {
      shouldCache: result => !result.skipped,
    });
    await coordinator.run('prize:wd:Q2', operation, {
      shouldCache: result => !result.skipped,
    });

    expect(operation).toHaveBeenCalledTimes(2);
  });
});
