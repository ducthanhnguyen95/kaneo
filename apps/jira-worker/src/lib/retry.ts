import { workerConfig } from "../config";

/**
 * WORKER-RETRY: classify Jira failures and compute backoff.
 *
 * - Transient (retry): network/timeouts, 429 rate limits, 5xx server errors.
 * - Permanent (dead): 400 (e.g. invalid transition), 401/403 (auth/permission),
 *   404 (issue/project gone), and other 4xx — retrying won't help.
 */
export function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

/** A thrown fetch error (DNS, connection reset, VPN down) is always transient. */
export function isTransientError(_error: unknown): boolean {
  return true;
}

/**
 * Exponential backoff with full jitter, capped. `attempts` is the number of
 * attempts already made (0 on first failure). A server-suggested delay
 * (Retry-After) takes precedence when present.
 */
export function computeBackoffMs(
  attempts: number,
  retryAfterMs?: number | null,
): number {
  if (retryAfterMs && retryAfterMs > 0) {
    return Math.min(retryAfterMs, workerConfig.retryMaxDelayMs);
  }

  const exp = workerConfig.retryBaseDelayMs * 2 ** Math.max(0, attempts);
  const capped = Math.min(exp, workerConfig.retryMaxDelayMs);
  // Full jitter: random in [base, capped] to avoid thundering herd.
  const jittered =
    workerConfig.retryBaseDelayMs +
    Math.random() * Math.max(0, capped - workerConfig.retryBaseDelayMs);
  return Math.round(jittered);
}
