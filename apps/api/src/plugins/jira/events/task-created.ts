import type { PluginContext, TaskCreatedEvent } from "../../types";
import type { JiraConfig } from "../config";
import {
  enqueueOutboxItem,
  hasJiraIssueLink,
  hasPendingCreateIssue,
  resolveJiraAccountId,
  resolveLegacyStatusSlug,
} from "../services/outbox";

/**
 * Format a date as `YYYY-MM-DD` for Jira's date fields, resolved in the Kaneo
 * display timezone so the calendar day matches the UI. A bare `toISOString()`
 * truncates in UTC and shifts the date back a day for positive-offset zones
 * (e.g. a due date of Jul 1 saved as Jun 30T17:00Z would sync as Jun 30).
 * Returns an empty string when there is no date (nothing to sync).
 */
function toJiraDate(date: Date | null | undefined): string {
  if (!date) {
    return "";
  }
  // en-CA yields a `YYYY-MM-DD` format; the timezone matches the Kaneo UI.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(date));
}

/**
 * PLUGIN-2: when a task is created, enqueue a `create_issue` intent so the
 * worker creates a flat Jira issue. We do NOT call Jira here — the API only
 * records the intent (Transactional Outbox); the worker performs the call under
 * the actor's Jira identity.
 *
 * On top of the issue itself, we enqueue follow-up intents for every field that
 * already has a value at creation time (description, priority, assignee, due
 * date, start date). This way "anything set when the task is created" syncs to
 * Jira immediately, instead of only on a later edit. We reuse the same
 * `update_field` / `assign` operations (and dedupe keys) as the update path, so
 * each field is applied — and fails — independently of the issue creation
 * itself. Per-task ordering guarantees the issue is created before these run.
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

  const syncFields = config.syncFields ?? {};

  // Sync the initial status (mirror of task.status_changed) so a task created
  // directly in a column is moved to the matching Jira status, not just on a
  // later status change. Skip Kaneo-internal staging states: "planned" is the
  // draft status used while uploading attachments (the real status arrives via
  // a later status change), and "archived" is not a real workflow target. The
  // worker no-ops when the issue is already at the target status.
  if (
    syncFields.status !== false &&
    event.status &&
    event.status !== "planned" &&
    event.status !== "archived"
  ) {
    const legacyStatusSlug = await resolveLegacyStatusSlug(
      event.projectId,
      event.status,
    );
    await enqueueOutboxItem({
      integrationId: context.integrationId,
      taskId: event.taskId,
      actorUserId,
      operation: "transition",
      payload: {
        targetStatusName: event.status,
        targetStatusAliases: legacyStatusSlug ? [legacyStatusSlug] : [],
        // Kept for workers deployed before targetStatusName was introduced.
        targetStatus: event.status,
      },
      dedupeKey: `transition:${event.taskId}`,
    });
  }

  // Each follow-up below is gated by its syncField toggle and only enqueued when
  // there is an actual value to sync, mirroring the update handlers.
  const enqueueField = (field: string, value: string) =>
    enqueueOutboxItem({
      integrationId: context.integrationId,
      taskId: event.taskId,
      actorUserId,
      operation: "update_field",
      payload: { field, value },
      dedupeKey: `update_field:${field}:${event.taskId}`,
    });

  const description = event.description?.trim();
  if (syncFields.description !== false && description) {
    await enqueueField("description", event.description ?? "");
  }

  // "no-priority" maps to no Jira priority, so there is nothing to sync.
  if (
    syncFields.priority !== false &&
    event.priority &&
    event.priority !== "no-priority"
  ) {
    await enqueueField("priority", event.priority);
  }

  const dueDate = toJiraDate(event.dueDate);
  if (syncFields.dueDate !== false && dueDate) {
    await enqueueField("dueDate", dueDate);
  }

  const startDate = toJiraDate(event.startDate);
  if (syncFields.startDate !== false && startDate) {
    await enqueueField("startDate", startDate);
  }

  if (syncFields.assignee !== false && event.userId) {
    const accountId = await resolveJiraAccountId(event.userId, config.siteUrl);
    // Only enqueue when we resolved a Jira identity; an assignee without a
    // connected Jira account has nothing to set (the worker would soft-skip).
    if (accountId) {
      await enqueueOutboxItem({
        integrationId: context.integrationId,
        taskId: event.taskId,
        actorUserId,
        operation: "assign",
        payload: { accountId, unassigned: false },
        dedupeKey: `assign:${event.taskId}`,
      });
    }
  }
}
