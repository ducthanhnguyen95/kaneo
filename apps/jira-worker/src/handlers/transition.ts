import type { JiraTransition } from "../lib/jira-client";
import {
  doTransition,
  getIssue,
  getProjectStatuses,
  getTransitions,
} from "../lib/jira-client";
import { resolveSyncContext } from "../lib/resolve-context";
import { isTransientStatus } from "../lib/retry";
import type { AlertCode } from "../lib/slack-alert";
import { httpErrorCode } from "../lib/slack-alert";
import type { OutboxItem, SyncCredential } from "../types";
import type { HandlerResult } from "./index";

function getTargetStatus(item: OutboxItem): string | null {
  const payload = item.payload as { targetStatus?: unknown };
  return typeof payload?.targetStatus === "string"
    ? payload.targetStatus
    : null;
}

/**
 * Turn a Kaneo column slug into a human Jira status name, e.g.
 * `to-do` -> "To Do", `in-progress` -> "In Progress", `done` -> "Done".
 */
function slugToStatusName(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Resolve the target Jira status name from the Kaneo column slug via
 * statusMapping. When a column has no explicit mapping, fall back to the
 * Title-cased slug (so default Kaneo columns map to "To Do" / "In Progress" /
 * "Done", matching a standard Jira workflow without manual configuration).
 */
function resolveTargetStatusName(
  slug: string,
  statusMapping: Record<string, string> | undefined,
): string {
  const mapped = statusMapping?.[slug]?.trim();
  return mapped || slugToStatusName(slug);
}

function findTransition(
  transitions: JiraTransition[],
  targetName: string,
): JiraTransition | null {
  const target = targetName.toLowerCase();
  return (
    transitions.find((t) => t.to?.name?.toLowerCase() === target) ??
    transitions.find((t) => t.name.toLowerCase() === target) ??
    null
  );
}

/**
 * When no transition matches, decide whether the target status simply does not
 * exist anywhere in the project (#3 invalid_target_status) or exists but is not
 * reachable from the issue's current status (#1 invalid_transition). This runs
 * only on the failure path (we are about to dead-letter either way), so the
 * extra lookup cost is acceptable. Falls back to #1 if the status list can't be
 * fetched, since "not reachable from here" is the safe, common explanation.
 */
async function classifyMissingTransition(
  credential: SyncCredential,
  projectKey: string,
  targetName: string,
): Promise<AlertCode> {
  try {
    const res = await getProjectStatuses(credential, projectKey);
    if (res.ok && res.data) {
      const target = targetName.toLowerCase();
      const exists = res.data.some((issueType) =>
        (issueType.statuses ?? []).some(
          (status) => status.name?.toLowerCase() === target,
        ),
      );
      if (!exists) {
        return "invalid_target_status";
      }
    }
  } catch {
    // Ignore lookup failures and keep the default classification below.
  }
  return "invalid_transition";
}

/**
 * WORKER-TRANSITION: move the linked Jira issue to the mapped status. Jira only
 * changes status via a transition valid from the issue's current state, so we
 * fetch available transitions and match by target status name. An unknown
 * status mapping or an invalid transition is permanent (dead): retrying won't
 * make an illegal workflow step legal.
 */
export const transitionHandler = async (
  item: OutboxItem,
): Promise<HandlerResult> => {
  const resolved = await resolveSyncContext(item);
  if (!resolved.ok) {
    return resolved.result;
  }

  const { config, issueLink, credential } = resolved.context;

  // No linked issue yet: nothing to transition. With per-task ordering, a
  // create_issue (if any) runs first; if the task simply isn't synced, skip.
  if (!issueLink) {
    return { status: "done" };
  }

  const slug = getTargetStatus(item);
  if (!slug) {
    return {
      status: "dead",
      error: "transition: missing targetStatus in payload",
      issueKey: issueLink.externalId,
      issueUrl: issueLink.url,
      code: "invalid_target_status",
    };
  }

  const targetName = resolveTargetStatusName(slug, config.statusMapping);
  const issueKey = issueLink.externalId;
  const issueUrl = issueLink.url;

  // Short-circuit when the issue is already at the target status. Jira exposes
  // no self-transition, so a "move" to the current status would otherwise be
  // misread as an invalid transition and dead-lettered. This is the common case
  // right after create_issue (the new issue often starts in the target status).
  let issueResponse: Awaited<ReturnType<typeof getIssue>>;
  try {
    issueResponse = await getIssue(credential, issueKey);
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }
  if (issueResponse.ok && issueResponse.data) {
    const currentName = issueResponse.data.fields?.status?.name;
    if (currentName && currentName.toLowerCase() === targetName.toLowerCase()) {
      return { status: "done" };
    }
  } else if (isTransientStatus(issueResponse.status)) {
    return {
      status: "retry",
      error: `Jira get issue transient error (HTTP ${issueResponse.status})`,
      retryDelayMs: issueResponse.retryAfterMs ?? undefined,
    };
  }
  // A non-transient failure to read the status falls through to the transition
  // listing below, which produces a precise, classified error.

  let listResponse: Awaited<ReturnType<typeof getTransitions>>;
  try {
    listResponse = await getTransitions(credential, issueKey);
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (!listResponse.ok || !listResponse.data) {
    if (isTransientStatus(listResponse.status)) {
      return {
        status: "retry",
        error: `Jira get transitions transient error (HTTP ${listResponse.status})`,
        retryDelayMs: listResponse.retryAfterMs ?? undefined,
      };
    }
    return {
      status: "dead",
      error:
        `Jira get transitions failed (HTTP ${listResponse.status}): ${listResponse.errorText ?? ""}`.trim(),
      issueKey,
      issueUrl,
      code: httpErrorCode(listResponse.status) ?? "invalid_transition",
    };
  }

  const transition = findTransition(listResponse.data.transitions, targetName);
  if (!transition) {
    const code = await classifyMissingTransition(
      credential,
      config.jiraProjectKey,
      targetName,
    );
    return {
      status: "dead",
      error: `No Jira transition to "${targetName}" from the issue's current status. Check statusMapping/workflow.`,
      issueKey,
      issueUrl,
      code,
    };
  }

  let transitionResponse: Awaited<ReturnType<typeof doTransition>>;
  try {
    transitionResponse = await doTransition(
      credential,
      issueKey,
      transition.id,
    );
  } catch (error) {
    return {
      status: "retry",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (transitionResponse.ok) {
    return { status: "done" };
  }

  if (isTransientStatus(transitionResponse.status)) {
    return {
      status: "retry",
      error: `Jira transition transient error (HTTP ${transitionResponse.status})`,
      retryDelayMs: transitionResponse.retryAfterMs ?? undefined,
    };
  }

  return {
    status: "dead",
    error:
      `Jira transition failed (HTTP ${transitionResponse.status}): ${transitionResponse.errorText ?? ""}`.trim(),
    issueKey,
    issueUrl,
    code: httpErrorCode(transitionResponse.status) ?? "invalid_transition",
  };
};
