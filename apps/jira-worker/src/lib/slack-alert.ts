import { workerConfig } from "../config";
import type { OutboxItem } from "../types";

/**
 * ALERT-1: notify a Slack channel when an outbox item is dead-lettered, so an
 * operator can investigate (and later requeue). Uses a dedicated incoming
 * webhook (JIRA_WORKER_SLACK_WEBHOOK_URL), separate from business Slack
 * notifications. Never includes tokens or other sensitive data.
 *
 * Fails soft: a Slack failure must not break the sync loop.
 */

/**
 * Operator-facing categories for a dead-letter, mapped 1:1 to the Jira sync
 * alert catalog. Each code resolves to a human title + remediation hint so the
 * Slack message reads like a runbook entry instead of a raw error string.
 */
export type AlertCode =
  | "invalid_transition"
  | "missing_account_mapping"
  | "invalid_target_status"
  | "create_failed"
  | "permission_denied"
  | "issue_not_found"
  | "network_timeout"
  | "unknown";

type AlertCatalogEntry = {
  title: string;
  solution: string;
};

const ALERT_CATALOG: Record<AlertCode, AlertCatalogEntry> = {
  invalid_transition: {
    title: "Invalid workflow transition",
    solution: "Check Jira workflow or status mapping configuration",
  },
  missing_account_mapping: {
    title: "Missing Jira account mapping",
    solution: "Configure user mapping between Kaneo and Jira",
  },
  invalid_target_status: {
    title: "Invalid target status",
    solution: "Verify status mapping configuration",
  },
  create_failed: {
    title: "Create task failed",
    solution: "Check Jira API response or required field configuration",
  },
  permission_denied: {
    title: "Permission denied",
    solution: "Check user role permissions in Jira project",
  },
  issue_not_found: {
    title: "Issue not found in Jira",
    solution: "Verify issue key or re-create issue",
  },
  network_timeout: {
    title: "Network / timeout error",
    solution: "Retry sync or check network connectivity",
  },
  unknown: {
    title: "Jira sync dead-letter",
    solution: "Investigate the error and requeue the outbox item",
  },
};

/**
 * Map a Jira HTTP status to an alert code for the permanent-failure cases the
 * catalog distinguishes. Returns `null` when the status is not specifically
 * classified, so the caller can fall back to an operation-specific code.
 */
export function httpErrorCode(status: number): AlertCode | null {
  if (status === 401 || status === 403) return "permission_denied";
  if (status === 404) return "issue_not_found";
  return null;
}

export type DeadLetterAlert = {
  item: OutboxItem;
  reason: string;
  code?: AlertCode;
  issueKey?: string | null;
  issueUrl?: string | null;
};

/**
 * Prefer a human identity for the actor: "Name (email)" when both are known,
 * otherwise whichever is available, falling back to the raw user id so the
 * field is never silently dropped.
 */
function formatActor(item: OutboxItem): string | null {
  const actor = item.actor;
  if (actor?.name && actor.email) {
    return `${actor.name} (${actor.email})`;
  }
  if (actor?.email) {
    return actor.email;
  }
  if (actor?.name) {
    return actor.name;
  }
  if (item.actorUserId) {
    return `\`${item.actorUserId}\``;
  }
  return null;
}

export function buildDeadLetterAlertText({
  item,
  reason,
  code = "unknown",
  issueKey,
  issueUrl,
}: DeadLetterAlert): string {
  const entry = ALERT_CATALOG[code] ?? ALERT_CATALOG.unknown;

  const lines = [`:rotating_light: *${entry.title}*`];

  if (issueKey) {
    // Render the issue as a clickable Jira link when we know its browse URL.
    lines.push(
      issueUrl
        ? `• Issue: <${issueUrl}|${issueKey}>`
        : `• Issue: \`${issueKey}\``,
    );
  }

  lines.push(`• Operation: \`${item.operation}\``);

  const targetStatus =
    typeof item.payload.targetStatusName === "string"
      ? item.payload.targetStatusName
      : typeof item.payload.targetStatus === "string"
        ? item.payload.targetStatus
        : null;
  if (targetStatus) {
    lines.push(`• Target status: \`${targetStatus}\``);
  }

  // Build a deep link that matches the web route:
  // /dashboard/workspace/:workspaceId/project/:projectId/task/:taskId
  // The project/workspace are resolved server-side at claim time; when either is
  // missing (task/project deleted) we omit the link rather than emit a 404 URL.
  if (item.taskId && item.projectId && item.workspaceId) {
    lines.push(
      `• Link Kaneo: ${workerConfig.clientBaseUrl}/dashboard/workspace/${item.workspaceId}/project/${item.projectId}/task/${item.taskId}`,
    );
  }

  lines.push(`• Reason: ${reason}`);

  const actorLabel = formatActor(item);
  if (actorLabel) {
    lines.push(`• Actor: ${actorLabel}`);
  }

  lines.push(`• Solution: ${entry.solution}`);
  lines.push(
    `• Outbox item: \`${item.id}\` (Attempts: ${item.attempts}/${item.maxAttempts})`,
  );

  return lines.join("\n");
}

export async function sendDeadLetterAlert(
  alert: DeadLetterAlert,
): Promise<void> {
  if (!workerConfig.slackWebhookUrl) {
    console.warn(
      `[jira-worker] dead-letter (Slack not configured): ${alert.item.operation} ${alert.item.id} — ${alert.reason}`,
    );
    return;
  }

  try {
    const response = await fetch(workerConfig.slackWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: buildDeadLetterAlertText(alert) }),
    });
    if (!response.ok) {
      console.error(
        `[jira-worker] Slack dead-letter alert failed (HTTP ${response.status})`,
      );
    }
  } catch (error) {
    console.error(
      "[jira-worker] failed to send Slack dead-letter alert:",
      error,
    );
  }
}
