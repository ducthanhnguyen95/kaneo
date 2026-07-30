import { and, eq, inArray } from "drizzle-orm";
import db from "../../../database";
import {
  columnTable,
  externalLinkTable,
  jiraSyncOutboxTable,
  jiraUserCredentialTable,
} from "../../../database/schema";
import {
  JIRA_ATTACHMENT_RESOURCE_TYPE,
  JIRA_ISSUE_RESOURCE_TYPE,
} from "../../../jira/sync-service";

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
    | "attachment"
    | "attachment_delete";
  payload: Record<string, unknown>;
  dedupeKey: string;
};

function normalizeStatusKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, "");
}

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
 * Resolve the pre-workflow column slug for a canonical workflow status name.
 * New outbox payloads include this alias so existing Jira statusMapping entries
 * keyed by a custom column slug keep working after the data migration.
 */
export async function resolveLegacyStatusSlug(
  projectId: string,
  statusName: string,
): Promise<string | null> {
  const columns = await db
    .select({ name: columnTable.name, slug: columnTable.slug })
    .from(columnTable)
    .where(eq(columnTable.projectId, projectId));
  const target = normalizeStatusKey(statusName);
  const match = columns.find(
    (column) =>
      normalizeStatusKey(column.name) === target ||
      normalizeStatusKey(column.slug) === target,
  );
  return match?.slug ?? null;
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

/**
 * Of the given Kaneo asset ids, return the subset that already have a recorded
 * Jira attachment link for this task. Used when a description edit removes an
 * embedded attachment: only assets actually synced to Jira need a delete intent,
 * so we never enqueue churn for images that were never uploaded.
 */
export async function filterSyncedAttachmentAssetIds(
  taskId: string,
  integrationId: string,
  assetIds: string[],
): Promise<string[]> {
  if (assetIds.length === 0) {
    return [];
  }

  const links = await db.query.externalLinkTable.findMany({
    where: and(
      eq(externalLinkTable.taskId, taskId),
      eq(externalLinkTable.integrationId, integrationId),
      eq(externalLinkTable.resourceType, JIRA_ATTACHMENT_RESOURCE_TYPE),
      inArray(externalLinkTable.externalId, assetIds),
    ),
    columns: { externalId: true },
  });

  return links.map((link) => link.externalId);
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
