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
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgresql://kaneo_user:kaneo_password@localhost:5432/kaneo",
  // Unique per process so multiple instances never claim the same outbox row.
  workerId:
    process.env.JIRA_WORKER_ID?.trim() ||
    `jira-worker-${hostname()}-${process.pid}`,
  // P0 uses polling (see PRE-3 / Q7); LISTEN/NOTIFY is a later optimization.
  pollIntervalMs: readInt("JIRA_WORKER_POLL_INTERVAL_MS", 2000),
  // Reclaim items whose worker died mid-flight (stale lock).
  lockTimeoutMs: readInt("JIRA_WORKER_LOCK_TIMEOUT_MS", 60000),
};

export type WorkerConfig = typeof workerConfig;
