import type { AlertCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import { createIssueHandler } from "./create-issue";
import { transitionHandler } from "./transition";
import { updateFieldHandler } from "./update-field";
import { validateCredential } from "./validate-credential";

/**
 * Result of handling a single outbox item.
 * - `done`: operation succeeded, mark item done.
 * - `retry`: transient failure, schedule another attempt (backoff). An optional
 *   `retryDelayMs` overrides the default backoff (e.g. honoring Retry-After).
 * - `dead`: permanent failure, move to dead-letter. `issueKey`/`issueUrl` are
 *   included when known so the Slack alert can link the Jira issue, and `code`
 *   classifies the failure for the operator-facing alert catalog.
 *
 * EPIC 2 implements create_issue + transition; update_field syncs
 * title/description. comment/assign/link_validate land in later epics.
 */
export type HandlerResult =
  | { status: "done" }
  | { status: "retry"; error: string; retryDelayMs?: number }
  | {
      status: "dead";
      error: string;
      issueKey?: string | null;
      issueUrl?: string | null;
      code?: AlertCode;
    };

export type OperationHandler = (item: OutboxItem) => Promise<HandlerResult>;

const noop: OperationHandler = async () => ({ status: "done" });

/**
 * Operation → handler map. Every operation the API can enqueue must have an
 * entry here; an unknown operation is treated as a permanent failure by the
 * worker loop.
 */
export const handlers: Record<string, OperationHandler> = {
  validate_credential: validateCredential,
  create_issue: createIssueHandler,
  transition: transitionHandler,
  update_field: updateFieldHandler,
  comment: noop,
  assign: noop,
  link_validate: noop,
};

export function routeOperation(operation: string): OperationHandler | null {
  return handlers[operation] ?? null;
}
