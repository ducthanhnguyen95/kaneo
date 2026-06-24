import { hostname } from "node:os";
import { config as loadEnv } from "dotenv-mono";

loadEnv();

function readInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const workerConfig = {
  // Kaneo API base URL (includes the `/api` prefix). The worker reaches the
  // outbox + credentials through this API instead of PostgreSQL directly.
  kaneoApiBaseUrl: (
    process.env.JIRA_WORKER_API_URL?.trim() || "http://localhost:1337/api"
  ).replace(/\/+$/, ""),
  // Shared service token authenticating the worker to the `/jira/sync` API.
  serviceToken: process.env.JIRA_WORKER_SERVICE_TOKEN?.trim() || "",
  // Unique per process; sent to the API so claimed rows are attributed to it.
  workerId:
    process.env.JIRA_WORKER_ID?.trim() ||
    `jira-worker-${hostname()}-${process.pid}`,
  // P0 uses polling (see PRE-3 / Q7); LISTEN/NOTIFY is a later optimization.
  pollIntervalMs: readInt("JIRA_WORKER_POLL_INTERVAL_MS", 2000),
  // ALERT-1: incoming webhook for dead-letter alerts. Empty = alerts disabled
  // (the worker logs instead). Kept separate from business Slack notifications.
  slackWebhookUrl: process.env.JIRA_WORKER_SLACK_WEBHOOK_URL?.trim() || "",
  // Used to build a deep link back to the Kaneo task in alert messages.
  clientBaseUrl: (
    process.env.KANEO_CLIENT_URL?.trim() || "http://localhost:5173"
  ).replace(/\/+$/, ""),
  // WORKER-RETRY backoff bounds (exponential, capped).
  retryBaseDelayMs: readInt("JIRA_WORKER_RETRY_BASE_MS", 5000),
  retryMaxDelayMs: readInt("JIRA_WORKER_RETRY_MAX_MS", 300000),
  // Abort a single Jira HTTP request after this long so a hung connection
  // becomes a transient failure (retry → eventual network/timeout alert)
  // instead of stalling the worker loop indefinitely.
  httpTimeoutMs: readInt("JIRA_WORKER_HTTP_TIMEOUT_MS", 15000),
  // Attachment uploads stream file bytes and can legitimately take longer than
  // a JSON call, so they get a more generous timeout.
  attachmentTimeoutMs: readInt("JIRA_WORKER_ATTACHMENT_TIMEOUT_MS", 120000),
};

export type WorkerConfig = typeof workerConfig;
