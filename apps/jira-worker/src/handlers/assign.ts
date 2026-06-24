import { assignIssue } from "../lib/jira-client";
import { noIssueLinkResult, resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import { httpErrorCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import type { HandlerResult } from "./index";

type AssignPayload = {
  accountId?: unknown;
  unassigned?: unknown;
};

function getPayload(item: OutboxItem): {
  accountId: string | null;
  unassigned: boolean;
} {
  const payload = item.payload as AssignPayload;
  const accountId =
    typeof payload?.accountId === "string" ? payload.accountId : null;
  const unassigned = payload?.unassigned === true;
  return { accountId, unassigned };
}

/**
 * WORKER-ASSIGN: set or clear the Jira assignee. The new assignee's accountId
 * is resolved API-side and carried in the payload. No linked issue → skip.
 *
 * Soft-skip (done) when the assignee has no Jira account mapping (accountId
 * null but the task is still assigned in Kaneo): we don't have an identity to
 * set, and this is not an operator-actionable failure. An explicit unassign
 * (unassigned=true) clears the Jira assignee.
 */
export const assignHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { config, issueLink, credential } = resolved.context;

  if (!issueLink) {
    return noIssueLinkResult(config);
  }

  const { accountId, unassigned } = getPayload(item);

  // Assignee exists in Kaneo but has no Jira mapping: nothing to set.
  if (!accountId && !unassigned) {
    return { status: "done" };
  }

  const issueKey = issueLink.externalId;
  const issueUrl = issueLink.url;

  let response: Awaited<ReturnType<typeof assignIssue>>;
  try {
    response = await assignIssue(credential, issueKey, accountId);
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (response.ok) {
    return { status: "done" };
  }

  if (isTransientStatus(response.status)) {
    return {
      status: "retry",
      error: `Jira assign transient error (HTTP ${response.status})`,
      retryDelayMs: response.retryAfterMs ?? undefined,
    };
  }

  return {
    status: "dead",
    error:
      `Jira assign failed (HTTP ${response.status}): ${response.errorText ?? ""}`.trim(),
    issueKey,
    issueUrl,
    code: httpErrorCode(response.status) ?? "missing_account_mapping",
  };
};
