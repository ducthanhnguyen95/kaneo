import type { PluginContext, TaskStatusChangedEvent } from "../../types";
import type { JiraConfig } from "../config";
import { enqueueOutboxItem, resolveLegacyStatusSlug } from "../services/outbox";

const INTERNAL_STATUSES = new Set(["planned", "archived"]);

/**
 * PLUGIN-3: on a status change, enqueue a `transition` intent carrying the
 * canonical workflow status name. A legacy column slug is included as an alias
 * so pre-migration statusMapping configurations remain valid.
 *
 * Gated by `syncFields.status` (default on). Per-task ordering in the outbox
 * guarantees this runs after the task's create_issue, so the issue exists.
 */
export async function handleTaskStatusChanged(
  event: TaskStatusChangedEvent,
  context: PluginContext,
): Promise<void> {
  const config = context.config as JiraConfig;

  if (
    config.syncFields?.status === false ||
    INTERNAL_STATUSES.has(event.newStatus.trim().toLowerCase())
  ) {
    return;
  }

  const legacyStatusSlug = await resolveLegacyStatusSlug(
    event.projectId,
    event.newStatus,
  );

  await enqueueOutboxItem({
    integrationId: context.integrationId,
    taskId: event.taskId,
    actorUserId: event.userId,
    operation: "transition",
    payload: {
      targetStatusName: event.newStatus,
      targetStatusAliases: legacyStatusSlug ? [legacyStatusSlug] : [],
      // Keep the legacy fields during rolling deployments and for old workers.
      targetStatus: event.newStatus,
      previousStatusName: event.oldStatus,
      previousStatus: event.oldStatus,
    },
    dedupeKey: `transition:${event.taskId}`,
  });
}
