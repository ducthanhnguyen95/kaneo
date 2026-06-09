import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Standalone mirror of the `jira_sync_outbox` table defined in
 * `apps/api/src/database/schema.ts`. The worker runs as an independent
 * process (potentially inside the VPN) and only needs this single table,
 * so it intentionally does not import the full API schema.
 *
 * Keep column names/types in sync with the API definition. Migrations are
 * owned and applied by the API (`apps/api/drizzle/`); the worker never
 * generates or runs migrations.
 */
export const jiraSyncOutboxTable = pgTable(
  "jira_sync_outbox",
  {
    id: text("id").primaryKey(),
    integrationId: text("integration_id").notNull(),
    taskId: text("task_id").notNull(),
    actorUserId: text("actor_user_id"),
    operation: text("operation").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    dedupeKey: text("dedupe_key"),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(6),
    nextRetryAt: timestamp("next_retry_at", { mode: "date" }),
    lastError: text("last_error"),
    lockedBy: text("locked_by"),
    lockedAt: timestamp("locked_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("jira_sync_outbox_status_nextRetryAt_idx").on(
      table.status,
      table.nextRetryAt,
    ),
    index("jira_sync_outbox_taskId_idx").on(table.taskId),
    index("jira_sync_outbox_integrationId_idx").on(table.integrationId),
    index("jira_sync_outbox_dedupeKey_idx").on(table.dedupeKey),
  ],
);

export type OutboxItem = typeof jiraSyncOutboxTable.$inferSelect;

export const outboxStatus = {
  pending: "pending",
  processing: "processing",
  done: "done",
  dead: "dead",
  // Reserved for hierarchy strategy "tree" (EPIC 7); unused in P0.
  waitingParent: "waiting_parent",
} as const;

export type OutboxStatus = (typeof outboxStatus)[keyof typeof outboxStatus];
