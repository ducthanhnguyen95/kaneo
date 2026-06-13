import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import db from "../database";
import {
  jiraSyncOutboxTable,
  jiraUserCredentialTable,
} from "../database/schema";
import { decryptSecret } from "../notification-preferences/secrets";

/**
 * Server-side counterparts of the operations the Jira worker used to perform
 * directly against PostgreSQL. The worker now reaches these through the
 * service-token protected `/jira/sync` API, so the DB (and the encryption key)
 * never have to be exposed to the worker's network (see solution §5/§10).
 */

const OUTBOX_STATUS = {
  pending: "pending",
  processing: "processing",
  done: "done",
  dead: "dead",
} as const;

// Minimal retry placeholder (matches the EPIC 0 worker behaviour); full
// transient/permanent classification + backoff lands in EPIC 2 (WORKER-RETRY).
const DEFAULT_RETRY_DELAY_MS = 5000;

export type OutboxItemDto = typeof jiraSyncOutboxTable.$inferSelect;

/**
 * Atomically claim the next due outbox item.
 *
 * Concurrency safety (DoD: "nhiều worker không xử lý trùng"):
 * - `FOR UPDATE SKIP LOCKED` lets parallel workers grab different rows.
 * - Flipping status to `processing` in the same transaction prevents the row
 *   from being re-claimed after the row lock is released.
 * - The `NOT EXISTS` guard enforces a per-task lock: we never claim a task
 *   that already has an item being processed, preserving per-task ordering.
 */
export async function claimNextOutboxItem(
  workerId: string,
): Promise<OutboxItemDto | null> {
  return db.transaction(async (tx) => {
    const [candidate] = await tx
      .select({ id: jiraSyncOutboxTable.id })
      .from(jiraSyncOutboxTable)
      .where(
        and(
          eq(jiraSyncOutboxTable.status, OUTBOX_STATUS.pending),
          or(
            isNull(jiraSyncOutboxTable.nextRetryAt),
            lte(jiraSyncOutboxTable.nextRetryAt, new Date()),
          ),
          sql`not exists (
            select 1 from jira_sync_outbox as locked_task
            where locked_task.task_id = ${jiraSyncOutboxTable.taskId}
            and locked_task.status = ${OUTBOX_STATUS.processing}
          )`,
        ),
      )
      .orderBy(asc(jiraSyncOutboxTable.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!candidate) {
      return null;
    }

    const [claimed] = await tx
      .update(jiraSyncOutboxTable)
      .set({
        status: OUTBOX_STATUS.processing,
        lockedBy: workerId,
        lockedAt: new Date(),
      })
      .where(eq(jiraSyncOutboxTable.id, candidate.id))
      .returning();

    return claimed ?? null;
  });
}

export async function completeOutboxItem(id: string): Promise<boolean> {
  const updated = await db
    .update(jiraSyncOutboxTable)
    .set({
      status: OUTBOX_STATUS.done,
      lastError: null,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, id))
    .returning({ id: jiraSyncOutboxTable.id });

  return updated.length > 0;
}

export async function deadLetterOutboxItem(
  id: string,
  error: string,
): Promise<boolean> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, id),
  });

  if (!item) {
    return false;
  }

  await db
    .update(jiraSyncOutboxTable)
    .set({
      status: OUTBOX_STATUS.dead,
      attempts: item.attempts + 1,
      lastError: error,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, id));

  return true;
}

/**
 * Schedule a retry, or dead-letter the item once attempts are exhausted. This
 * is the server-side home of the worker's former `scheduleRetryOrDead`.
 */
export async function retryOutboxItem(
  id: string,
  error: string,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
): Promise<"pending" | "dead" | "not_found"> {
  const item = await db.query.jiraSyncOutboxTable.findFirst({
    where: eq(jiraSyncOutboxTable.id, id),
  });

  if (!item) {
    return "not_found";
  }

  const attempts = item.attempts + 1;

  if (attempts >= item.maxAttempts) {
    await db
      .update(jiraSyncOutboxTable)
      .set({
        status: OUTBOX_STATUS.dead,
        attempts,
        lastError: error,
        lockedBy: null,
        lockedAt: null,
      })
      .where(eq(jiraSyncOutboxTable.id, id));
    return "dead";
  }

  await db
    .update(jiraSyncOutboxTable)
    .set({
      status: OUTBOX_STATUS.pending,
      attempts,
      lastError: error,
      nextRetryAt: new Date(Date.now() + retryDelayMs),
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, id));

  return "pending";
}

export type SyncCredential = {
  id: string;
  userId: string;
  siteUrl: string;
  jiraEmail: string;
  // Decrypted on the server so the worker never needs the encryption key.
  // `null` when the stored token cannot be decrypted.
  apiToken: string | null;
  jiraAccountId: string | null;
  isValid: boolean;
};

export async function getSyncCredential(
  id: string,
): Promise<SyncCredential | null> {
  const credential = await db.query.jiraUserCredentialTable.findFirst({
    where: eq(jiraUserCredentialTable.id, id),
  });

  if (!credential) {
    return null;
  }

  let apiToken: string | null = null;
  try {
    apiToken = decryptSecret(credential.apiTokenEncrypted) ?? null;
  } catch {
    apiToken = null;
  }

  return {
    id: credential.id,
    userId: credential.userId,
    siteUrl: credential.siteUrl,
    jiraEmail: credential.jiraEmail,
    apiToken,
    jiraAccountId: credential.jiraAccountId,
    isValid: credential.isValid,
  };
}

export async function recordCredentialValidation(
  id: string,
  result: {
    isValid: boolean;
    jiraAccountId?: string | null;
    displayName?: string | null;
    lastError?: string | null;
  },
): Promise<boolean> {
  const updated = await db
    .update(jiraUserCredentialTable)
    .set({
      isValid: result.isValid,
      jiraAccountId: result.jiraAccountId ?? null,
      displayName: result.displayName ?? null,
      lastValidatedAt: new Date(),
      lastError: result.lastError ?? null,
      updatedAt: new Date(),
    })
    .where(eq(jiraUserCredentialTable.id, id))
    .returning({ id: jiraUserCredentialTable.id });

  return updated.length > 0;
}
