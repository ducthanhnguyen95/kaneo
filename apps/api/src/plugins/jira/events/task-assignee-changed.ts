import type { PluginContext, TaskAssigneeChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem, resolveJiraAccountId } from "../services/outbox";

/**
 * On an assignee change, enqueue an `assign` intent. Jira identifies users by
 * accountId, so we resolve the new assignee's Jira accountId here (API side,
 * with DB access) from their own connected credential and embed it in the
 * payload. A null accountId (assignee not connected, or task unassigned) tells
 * the worker to clear the Jira assignee / soft-skip. Gated by
 * `syncFields.assignee` (default on).
 */
export async function handleTaskAssigneeChanged(
  event: TaskAssigneeChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.syncFields?.assignee === false) {
    return;
  }

  const accountId = event.newAssigneeId
    ? await resolveJiraAccountId(event.newAssigneeId, config.siteUrl)
    : null;

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "assign",
    payload: {
      accountId,
      // Distinguish "unassigned" (clear) from "assignee has no Jira mapping"
      // (soft-skip) so the worker can react differently.
      unassigned: event.newAssigneeId == null,
    },
    dedupeKey: `assign:${event.taskId}`,
  });
}
