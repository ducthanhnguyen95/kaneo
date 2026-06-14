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
export type DeadLetterAlert = {
  item: OutboxItem;
  reason: string;
  issueKey?: string | null;
};

function buildText({ item, reason, issueKey }: DeadLetterAlert): string {
  const lines = [
    ":rotating_light: *Jira sync dead-letter*",
    `• Operation: \`${item.operation}\``,
    `• Reason: ${reason}`,
  ];

  if (item.taskId) {
    lines.push(`• Task: \`${item.taskId}\``);
    lines.push(
      `• Kaneo: ${workerConfig.clientBaseUrl}/dashboard/tasks/${item.taskId}`,
    );
  }
  if (issueKey) {
    lines.push(`• Jira issue: \`${issueKey}\``);
  }
  if (item.actorUserId) {
    lines.push(`• Actor: \`${item.actorUserId}\``);
  }
  lines.push(`• Attempts: ${item.attempts}/${item.maxAttempts}`);
  lines.push(`• Outbox item: \`${item.id}\``);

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
    await fetch(workerConfig.slackWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: buildText(alert) }),
    });
  } catch (error) {
    console.error(
      "[jira-worker] failed to send Slack dead-letter alert:",
      error,
    );
  }
}
