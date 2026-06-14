import type { PluginContext, TaskCreatedEvent } from "../../types";
import type { JiraConfig } from "../config";
import {
  enqueueOutboxItem,
  hasJiraIssueLink,
  hasPendingCreateIssue,
} from "../services/outbox";

/**
 * PLUGIN-2: when a task is created, enqueue a `create_issue` intent so the
 * worker creates a flat Jira issue. We do NOT call Jira here — the API only
 * records the intent (Transactional Outbox); the worker performs the call under
 * the actor's Jira identity.
 *
 * Idempotency: skip when the task is already linked to a Jira issue or a
 * create_issue is already queued.
 */
export async function handleTaskCreated(
  event: TaskCreatedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (config.createIssueOnTaskCreated === false) {
    return;
  }

  const [alreadyLinked, alreadyQueued] = await Promise.all([
    hasJiraIssueLink(event.taskId, context.integrationId),
    hasPendingCreateIssue(event.taskId, context.integrationId),
  ]);

  if (alreadyLinked || alreadyQueued) {
    return;
  }

  // Attribute the issue to the task creator, not the assignee: an unassigned
  // task has an empty `userId`, which would violate the outbox FK and silently
  // drop the sync. The creator is the user who connected Jira.
  const actorUserId = event.creatorUserId || event.userId || null;

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId,
    operation: "create_issue",
    payload: {
      summary: event.title,
      status: event.status,
    },
    dedupeKey: `create_issue:${event.taskId}`,
  });
}
