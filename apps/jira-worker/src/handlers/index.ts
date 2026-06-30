import type { AlertCode } from "../lib/slack-alert";
import type { OutboxItem } from "../types";
import { assignHandler } from "./assign";
import { attachmentHandler } from "./attachment";
import { attachmentDeleteHandler } from "./attachment-delete";
import { commentHandler } from "./comment";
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
 * Implemented: create_issue, transition, update_field (title/description/
 * priority/dueDate/startDate/estimate), comment, assign, attachment,
 * attachment_delete. link_validate lands in a later epic.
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
  comment: commentHandler,
  assign: assignHandler,
  attachment: attachmentHandler,
  attachment_delete: attachmentDeleteHandler,
  link_validate: noop,
};

export function routeOperation(operation: string): OperationHandler | null {
  return handlers[operation] ?? null;
}
