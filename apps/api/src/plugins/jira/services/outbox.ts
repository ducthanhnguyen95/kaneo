import { and, eq, inArray } from "drizzle-orm";
import db from "../../../database";
import {
  externalLinkTable,
  jiraSyncOutboxTable,
} from "../../../database/schema";
import { JIRA_ISSUE_RESOURCE_TYPE } from "../../../jira/sync-service";

type EnqueueParams = {
  integrationId: string;
  taskId: string;
  actorUserId: string | null;
  operation: "create_issue" | "transition" | "update_field";
  payload: Record<string, unknown>;
  dedupeKey: string;
};

/**
 * Append an intent-to-sync row to the Jira outbox. This is the only place the
 * Jira plugin writes; the worker (via the `/jira/sync` API) owns the read side.
 *
 * Note: plugin events run after the business transaction commits (in-process
 * event emitter), so this is a standalone insert rather than part of the same
 * transaction as the task change.
 */
export async function enqueueOutboxItem(params: EnqueueParams): Promise<void> {
  await db.insert(jiraSyncOutboxTable).values({
    integrationId: params.integrationId,
    taskId: params.taskId,
    actorUserId: params.actorUserId,
    operation: params.operation,
    payload: params.payload,
    dedupeKey: params.dedupeKey,
  });
}

export async function hasJiraIssueLink(
  taskId: string,
  integrationId: string,
): Promise<boolean> {
  const link = await db.query.externalLinkTable.findFirst({
    where: and(
      eq(externalLinkTable.taskId, taskId),
      eq(externalLinkTable.integrationId, integrationId),
      eq(externalLinkTable.resourceType, JIRA_ISSUE_RESOURCE_TYPE),
    ),
  });

  return Boolean(link);
}

/**
 * True when an unfinished create_issue is already queued for this task, so we
 * don't enqueue a second one while the first is pending/processing/retrying.
 */
export async function hasPendingCreateIssue(
  taskId: string,
  integrationId: string,
): Promise<boolean> {
  const existing = await db.query.jiraSyncOutboxTable.findFirst({
    where: and(
      eq(jiraSyncOutboxTable.taskId, taskId),
      eq(jiraSyncOutboxTable.integrationId, integrationId),
      eq(jiraSyncOutboxTable.operation, "create_issue"),
      inArray(jiraSyncOutboxTable.status, ["pending", "processing"]),
    ),
  });

  return Boolean(existing);
}
