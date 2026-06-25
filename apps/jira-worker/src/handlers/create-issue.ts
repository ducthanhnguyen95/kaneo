import { kaneoApi } from "../lib/api-client";
import { browseUrl, createIssue } from "../lib/jira-client";
import { resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import { httpErrorCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import type { HandlerResult } from "./index";

function getSummary(item: OutboxItem): string | null {
  const payload = item.payload as { summary?: unknown };
  return typeof payload?.summary === "string" ? payload.summary : null;
}

/**
 * WORKER-CREATE: create a flat Jira issue for a task and record the link back in
 * Kaneo. Idempotent: if the task is already linked (context.issueLink) we skip,
 * so a retry never creates a duplicate issue.
 */
export const createIssueHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { config, issueLink, credential } = resolved.context;

  // Already linked → nothing to do (idempotency).
  if (issueLink) {
    return { status: "done" };
  }

  const summary = getSummary(item);
  if (!summary) {
    return {
      status: "dead",
      error: "create_issue: missing summary in payload",
      code: "create_failed",
    };
  }

  let response: Awaited<ReturnType<typeof createIssue>>;
  try {
    response = await createIssue(credential, {
      projectKey: config.jiraProjectKey,
      issueType: config.defaultIssueType,
      summary,
    });
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (response.ok && response.data) {
    const issueKey = response.data.key;
    await kaneoApi.recordIssueLink(item.id, {
      externalId: issueKey,
      url: browseUrl(config.siteUrl, issueKey),
      title: summary,
    });
    return { status: "done" };
  }

  if (isTransientStatus(response.status)) {
    return {
      status: "retry",
      error: `Jira create issue transient error (HTTP ${response.status})`,
      retryDelayMs: response.retryAfterMs ?? undefined,
    };
  }

  return {
    status: "dead",
    error:
      `Jira create issue failed (HTTP ${response.status}): ${response.errorText ?? ""}`.trim(),
    code: httpErrorCode(response.status) ?? "create_failed",
  };
};
