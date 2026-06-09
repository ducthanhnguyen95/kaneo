import type { OutboxItem } from "../db/schema";

/**
 * Result of handling a single outbox item.
 * - `done`: operation succeeded, mark item done.
 * - `retry`: transient failure, schedule another attempt (backoff).
 * - `dead`: permanent failure, move to dead-letter.
 *
 * P0 handlers are no-ops that always return `done`. Real Jira calls and
 * error classification arrive in EPIC 1/2 (WORKER-VAL, WORKER-CREATE,
 * WORKER-TRANSITION, WORKER-RETRY).
 */
export type HandlerResult =
  | { status: "done" }
  | { status: "retry"; error: string }
  | { status: "dead"; error: string };

export type OperationHandler = (item: OutboxItem) => Promise<HandlerResult>;

const noop: OperationHandler = async () => ({ status: "done" });

/**
 * Operation → handler map. Every operation the API can enqueue must have an
 * entry here; an unknown operation is treated as a permanent failure by the
 * worker loop.
 */
export const handlers: Record<string, OperationHandler> = {
  validate_credential: noop,
  create_issue: noop,
  transition: noop,
  update_field: noop,
  comment: noop,
  assign: noop,
  link_validate: noop,
};

export function routeOperation(operation: string): OperationHandler | null {
  return handlers[operation] ?? null;
}
