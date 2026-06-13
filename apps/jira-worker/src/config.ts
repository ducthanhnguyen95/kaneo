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
};

export type WorkerConfig = typeof workerConfig;
