import { sql } from './db.ts';

const LEASE_MINUTES = 15;
const RETRY_COOLDOWN_SECONDS = 30;
const SUCCESS_COOLDOWN_HOURS = 6;

export type PrizeSyncClaim =
  | { prizeId: number; lockId: string }
  | { prizeId: number; skippedReason: 'sync_in_progress' | 'recently_synced' | 'retry_cooldown' };

export async function claimPrizeSync(
  prizeUri: string,
  prizeName: string | null,
  existingPrizeId?: number,
): Promise<PrizeSyncClaim> {
  const lockId = crypto.randomUUID();
  const rows = existingPrizeId
    ? await sql`
        UPDATE "LiteraryPrize"
        SET "syncLockId" = ${lockId}::uuid, "syncStartedAt" = now(), "lastSyncAttemptAt" = now()
        WHERE id = ${existingPrizeId}
          AND (
            "syncLockId" IS NULL
            OR "syncStartedAt" IS NULL
            OR "syncStartedAt" < now() - (${LEASE_MINUTES} * interval '1 minute')
          )
          AND (
            "lastSyncAttemptAt" IS NULL
            OR "lastSyncAttemptAt" < now() - (${RETRY_COOLDOWN_SECONDS} * interval '1 second')
          )
          AND (
            "lastSyncedAt" IS NULL
            OR "lastSyncedAt" < now() - (${SUCCESS_COOLDOWN_HOURS} * interval '1 hour')
          )
        RETURNING id
      `
    : await sql`
        INSERT INTO "LiteraryPrize" (name, "inventaireUri", "syncLockId", "syncStartedAt", "lastSyncAttemptAt")
        VALUES (${prizeName}, ${prizeUri}, ${lockId}::uuid, now(), now())
        ON CONFLICT ("inventaireUri") DO UPDATE SET
          "syncLockId" = EXCLUDED."syncLockId",
          "syncStartedAt" = EXCLUDED."syncStartedAt",
          "lastSyncAttemptAt" = EXCLUDED."lastSyncAttemptAt"
        WHERE (
          "LiteraryPrize"."syncLockId" IS NULL
          OR "LiteraryPrize"."syncStartedAt" IS NULL
          OR "LiteraryPrize"."syncStartedAt" < now() - (${LEASE_MINUTES} * interval '1 minute')
        )
        AND (
          "LiteraryPrize"."lastSyncAttemptAt" IS NULL
          OR "LiteraryPrize"."lastSyncAttemptAt" < now() - (${RETRY_COOLDOWN_SECONDS} * interval '1 second')
        )
        AND (
          "LiteraryPrize"."lastSyncedAt" IS NULL
          OR "LiteraryPrize"."lastSyncedAt" < now() - (${SUCCESS_COOLDOWN_HOURS} * interval '1 hour')
        )
        RETURNING id
      `;

  if (rows.length) return { prizeId: rows[0].id, lockId };

  const [existingPrize] = await sql`
    SELECT id, "syncLockId", "syncStartedAt", "lastSyncAttemptAt", "lastSyncedAt"
    FROM "LiteraryPrize"
    WHERE "inventaireUri" = ${prizeUri}
    LIMIT 1
  `;
  if (!existingPrize) {
    throw new Error(`Could not claim prize sync lease for ${prizeUri}: prize row was not found`);
  }

  const leaseIsActive = existingPrize.syncLockId &&
    existingPrize.syncStartedAt &&
    Date.now() - new Date(existingPrize.syncStartedAt).getTime() < LEASE_MINUTES * 60_000;
  const recentlySynced = existingPrize.lastSyncedAt &&
    Date.now() - new Date(existingPrize.lastSyncedAt).getTime() <
      SUCCESS_COOLDOWN_HOURS * 60 * 60_000;

  return {
    prizeId: existingPrize.id,
    skippedReason: leaseIsActive
      ? 'sync_in_progress'
      : recentlySynced
        ? 'recently_synced'
        : 'retry_cooldown',
  };
}

export async function releasePrizeSync(
  prizeId: number,
  lockId: string,
  succeeded: boolean,
): Promise<void> {
  await sql`
    UPDATE "LiteraryPrize"
    SET
      "syncLockId" = NULL,
      "syncStartedAt" = NULL,
      "lastSyncedAt" = CASE WHEN ${succeeded} THEN now() ELSE "lastSyncedAt" END
    WHERE id = ${prizeId} AND "syncLockId" = ${lockId}::uuid
  `;
}
