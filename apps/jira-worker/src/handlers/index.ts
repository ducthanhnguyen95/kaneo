import type { OutboxItem } from "../types";
import { validateCredential } from "./validate-credential";

/**
 * Result of handling a single outbox item.
 * - `done`: operation succeeded, mark item done.
 * - `retry`: transient failure, schedule another attempt (backoff).
 * - `dead`: permanent failure, move to dead-letter.
 *
 * Sync handlers (create_issue, transition, ...) remain no-ops until EPIC 2.
 * `validate_credential` is implemented in EPIC 1 (WORKER-VAL).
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
  validate_credential: validateCredential,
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
