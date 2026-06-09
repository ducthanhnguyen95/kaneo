import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import { workerConfig } from "./config";
import { db, pool } from "./db";
import {
  jiraSyncOutboxTable,
  type OutboxItem,
  outboxStatus,
} from "./db/schema";
import { routeOperation } from "./handlers";

let stopping = false;
let activeItem: Promise<void> | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
async function claimNext(): Promise<OutboxItem | null> {
  return db.transaction(async (tx) => {
    const [candidate] = await tx
      .select({ id: jiraSyncOutboxTable.id })
      .from(jiraSyncOutboxTable)
      .where(
        and(
          eq(jiraSyncOutboxTable.status, outboxStatus.pending),
          or(
            isNull(jiraSyncOutboxTable.nextRetryAt),
            lte(jiraSyncOutboxTable.nextRetryAt, new Date()),
          ),
          sql`not exists (
            select 1 from jira_sync_outbox as locked_task
            where locked_task.task_id = ${jiraSyncOutboxTable.taskId}
            and locked_task.status = ${outboxStatus.processing}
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
        status: outboxStatus.processing,
        lockedBy: workerConfig.workerId,
        lockedAt: new Date(),
      })
      .where(eq(jiraSyncOutboxTable.id, candidate.id))
      .returning();

    return claimed ?? null;
  });
}

async function markDone(item: OutboxItem): Promise<void> {
  await db
    .update(jiraSyncOutboxTable)
    .set({
      status: outboxStatus.done,
      lastError: null,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, item.id));
}

async function markDead(item: OutboxItem, error: string): Promise<void> {
  await db
    .update(jiraSyncOutboxTable)
    .set({
      status: outboxStatus.dead,
      attempts: item.attempts + 1,
      lastError: error,
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, item.id));
}

/**
 * Minimal retry placeholder. Full transient/permanent classification and
 * backoff policy land in EPIC 2 (WORKER-RETRY); here we just bump attempts,
 * apply a fixed delay, and dead-letter once attempts are exhausted.
 */
async function scheduleRetryOrDead(
  item: OutboxItem,
  error: string,
): Promise<void> {
  const attempts = item.attempts + 1;
  if (attempts >= item.maxAttempts) {
    await markDead(item, error);
    return;
  }

  await db
    .update(jiraSyncOutboxTable)
    .set({
      status: outboxStatus.pending,
      attempts,
      lastError: error,
      nextRetryAt: new Date(Date.now() + workerConfig.pollIntervalMs),
      lockedBy: null,
      lockedAt: null,
    })
    .where(eq(jiraSyncOutboxTable.id, item.id));
}

async function processItem(item: OutboxItem): Promise<void> {
  console.log(
    `[jira-worker] ${workerConfig.workerId} processing ${item.id} (op=${item.operation})`,
  );

  const handler = routeOperation(item.operation);
  if (!handler) {
    await markDead(item, `No handler for operation "${item.operation}"`);
    return;
  }

  try {
    const result = await handler(item);
    if (result.status === "done") {
      await markDone(item);
    } else if (result.status === "dead") {
      await markDead(item, result.error);
    } else {
      await scheduleRetryOrDead(item, result.error);
    }
  } catch (error) {
    await scheduleRetryOrDead(
      item,
      error instanceof Error ? error.message : String(error),
    );
  }
}

export async function startWorker(): Promise<void> {
  console.log(
    `[jira-worker] started id=${workerConfig.workerId} poll=${workerConfig.pollIntervalMs}ms`,
  );

  while (!stopping) {
    try {
      const item = await claimNext();
      if (!item) {
        await sleep(workerConfig.pollIntervalMs);
        continue;
      }

      activeItem = processItem(item);
      await activeItem;
      activeItem = null;
    } catch (error) {
      console.error("[jira-worker] poll loop error:", error);
      await sleep(workerConfig.pollIntervalMs);
    }
  }

  console.log("[jira-worker] poll loop stopped");
}

export async function stopWorker(): Promise<void> {
  stopping = true;
  if (activeItem) {
    await activeItem.catch(() => undefined);
  }
  await pool.end();
}
