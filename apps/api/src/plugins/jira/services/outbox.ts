import { and, eq, inArray } from "drizzle-orm";
import db from "../../../database";
import {
  externalLinkTable,
  jiraSyncOutboxTable,
  jiraUserCredentialTable,
} from "../../../database/schema";
import { JIRA_ISSUE_RESOURCE_TYPE } from "../../../jira/sync-service";

type EnqueueParams = {
  integrationId: string;
  taskId: string;
  actorUserId: string | null;
  operation:
    | "create_issue"
    | "transition"
    | "update_field"
    | "comment"
    | "assign"
    | "attachment";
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

/**
 * Resolve the Jira accountId for a Kaneo user on a given site. Jira's assignee
 * API needs an accountId, not an email/name, so we look it up from the user's
 * own connected Jira credential. Returns null when the user hasn't connected
 * Jira for this site (the worker then soft-skips the assignment).
 *
 * Resolved here (API side, with DB access) and embedded in the outbox payload
 * so the DB-less worker never has to map identities itself.
 */
export async function resolveJiraAccountId(
  userId: string,
  siteUrl: string,
): Promise<string | null> {
  const normalizedSite = siteUrl.trim().replace(/\/+$/, "");
  const credential = await db.query.jiraUserCredentialTable.findFirst({
    where: and(
      eq(jiraUserCredentialTable.userId, userId),
      eq(jiraUserCredentialTable.siteUrl, normalizedSite),
    ),
    columns: { jiraAccountId: true },
  });

  return credential?.jiraAccountId ?? null;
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
