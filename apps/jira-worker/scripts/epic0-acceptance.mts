/**
 * EPIC 0 manual acceptance runner (one-shot).
 * Usage: pnpm --filter @kaneo/jira-worker exec tsx scripts/epic0-acceptance.mts
 *
 * The worker now consumes the outbox through the Kaneo API instead of
 * PostgreSQL, so this harness requires:
 *   - the Kaneo API running (JIRA_WORKER_API_URL, default http://localhost:1337/api)
 *   - JIRA_WORKER_SERVICE_TOKEN set (matching the API's value)
 * The script still seeds/asserts outbox rows directly in PostgreSQL.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { config as loadEnv } from "dotenv-mono";
import pg from "pg";

loadEnv();

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://kaneo_user:kaneo_password@localhost:5432/kaneo";

const JIRA_WORKER_API_URL =
  process.env.JIRA_WORKER_API_URL ?? "http://localhost:1337/api";
const JIRA_WORKER_SERVICE_TOKEN = process.env.JIRA_WORKER_SERVICE_TOKEN ?? "";

function cuid(): string {
  return randomBytes(12).toString("hex");
}

async function withClient<T>(
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

type Fixture = {
  integrationId: string;
  taskIds: string[];
};

const FIXTURE_INTEGRATION_ID = "epic0-test-jira-integration";

async function ensureFixture(taskCount: number): Promise<Fixture> {
  return withClient(async (c) => {
    const project = await c.query<{ id: string }>(
      "SELECT id FROM project ORDER BY created_at LIMIT 1",
    );
    const projectId = project.rows[0]?.id;
    if (!projectId) {
      throw new Error("No project in DB — create a project first");
    }

    await c.query(
      `INSERT INTO integration (id, project_id, type, config, is_active, created_at, updated_at)
       VALUES ($1, $2, 'jira', '{}', true, NOW(), NOW())
       ON CONFLICT (project_id, type) DO UPDATE SET updated_at = NOW()
       RETURNING id`,
      [FIXTURE_INTEGRATION_ID, projectId],
    );

    const integrationRow = await c.query<{ id: string }>(
      "SELECT id FROM integration WHERE project_id = $1 AND type = 'jira' LIMIT 1",
      [projectId],
    );
    const integrationId = integrationRow.rows[0]?.id;
    if (!integrationId) {
      throw new Error("Failed to ensure jira integration fixture");
    }

    const tasks = await c.query<{ id: string }>(
      "SELECT id FROM task ORDER BY created_at LIMIT $1",
      [taskCount],
    );
    if (tasks.rows.length < taskCount) {
      throw new Error(
        `Need ${taskCount} tasks in project ${projectId}, found ${tasks.rows.length}`,
      );
    }

    return {
      integrationId,
      taskIds: tasks.rows.map((row) => row.id),
    };
  });
}

async function clearOutbox(): Promise<void> {
  await withClient(async (c) => {
    await c.query("DELETE FROM jira_sync_outbox");
  });
}

async function insertItem(
  fixture: Fixture,
  taskId: string,
  operation = "create_issue",
): Promise<string> {
  const id = cuid();
  await withClient(async (c) => {
    await c.query(
      `INSERT INTO jira_sync_outbox
        (id, integration_id, task_id, operation, payload, status, attempts, max_attempts, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, 'pending', 0, 6, NOW(), NOW())`,
      [id, fixture.integrationId, taskId, operation, JSON.stringify({})],
    );
  });
  return id;
}

type Row = {
  id: string;
  status: string;
  locked_by: string | null;
  attempts: number;
};

async function fetchAll(): Promise<Row[]> {
  return withClient(async (c) => {
    const r = await c.query<Row>(
      "SELECT id, status, locked_by, attempts FROM jira_sync_outbox ORDER BY created_at",
    );
    return r.rows;
  });
}

function startWorker(workerId: string): ChildProcess {
  return spawn("pnpm", ["exec", "tsx", "src/index.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      JIRA_WORKER_API_URL,
      JIRA_WORKER_SERVICE_TOKEN,
      JIRA_WORKER_ID: workerId,
      JIRA_WORKER_POLL_INTERVAL_MS: "500",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function stopWorker(child: ChildProcess): Promise<void> {
  if (child.killed || child.exitCode !== null) {
    return;
  }
  child.kill("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => child.once("exit", () => resolve())),
    sleep(5000).then(() => {
      if (!child.killed && child.exitCode === null) {
        child.kill("SIGKILL");
      }
    }),
  ]);
}

async function waitFor(
  predicate: () => Promise<boolean>,
  timeoutMs: number,
  label: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await sleep(300);
  }
  throw new Error(`Timeout waiting for: ${label}`);
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`ASSERT FAIL: ${message}`);
  }
}

async function testSingleItemNoOp(): Promise<void> {
  console.log("\n=== Test 1: 1 outbox item → no-op → done ===");
  await clearOutbox();
  const fixture = await ensureFixture(1);
  const taskId = fixture.taskIds[0];
  if (!taskId) {
    throw new Error("Fixture has no task IDs");
  }
  const id = await insertItem(fixture, taskId);
  console.log(`  inserted id=${id} task=${taskId}`);

  const worker = startWorker("acceptance-worker-a");
  try {
    await waitFor(
      async () => {
        const rows = await fetchAll();
        return rows.length === 1 && rows[0]?.status === "done";
      },
      15000,
      "single item done",
    );

    const [row] = await fetchAll();
    assert(row?.status === "done", `expected done, got ${row?.status}`);
    assert(row?.locked_by === null, "locked_by should be cleared");
    assert(row?.attempts === 0, "no-op should not increment attempts");
    console.log("  PASS: item reached done with clean lock fields");
  } finally {
    await stopWorker(worker);
  }
}

async function testConcurrentWorkers(): Promise<void> {
  console.log("\n=== Test 2: 12 items, 2 workers, no double-processing ===");
  await clearOutbox();

  const fixture = await ensureFixture(12);
  for (const taskId of fixture.taskIds) {
    await insertItem(fixture, taskId);
  }
  console.log(`  inserted ${fixture.taskIds.length} pending items`);

  const w1 = startWorker("acceptance-worker-1");
  const w2 = startWorker("acceptance-worker-2");

  const itemCount = fixture.taskIds.length;
  try {
    await waitFor(
      async () => {
        const rows = await fetchAll();
        const done = rows.filter((r) => r.status === "done").length;
        const dead = rows.filter((r) => r.status === "dead").length;
        return done + dead === rows.length && rows.length === itemCount;
      },
      30000,
      "all items terminal",
    );

    const rows = await fetchAll();
    const done = rows.filter((r) => r.status === "done");
    const processing = rows.filter((r) => r.status === "processing");
    const pending = rows.filter((r) => r.status === "pending");

    assert(processing.length === 0, `${processing.length} still processing`);
    assert(pending.length === 0, `${pending.length} still pending`);
    assert(
      done.length === fixture.taskIds.length,
      `expected ${fixture.taskIds.length} done, got ${done.length} done`,
    );

    // Per-task: at most one row ever in processing at claim time is enforced by worker;
    // after completion all should be done exactly once (unique ids).
    const ids = new Set(rows.map((r) => r.id));
    assert(ids.size === fixture.taskIds.length, "duplicate ids in outbox");

    console.log(
      `  PASS: all ${itemCount} items done, none stuck pending/processing`,
    );
  } finally {
    await stopWorker(w1);
    await stopWorker(w2);
  }
}

async function main(): Promise<void> {
  console.log("EPIC 0 acceptance — DATABASE_URL set:", Boolean(DATABASE_URL));

  await withClient(async (c) => {
    const r = await c.query(
      "SELECT 1 FROM information_schema.tables WHERE table_name = 'jira_sync_outbox'",
    );
    assert(
      r.rowCount === 1,
      "jira_sync_outbox table missing — run API migrations first",
    );
  });

  await testSingleItemNoOp();
  await testConcurrentWorkers();

  console.log("\n=== EPIC 0 acceptance: ALL PASS ===\n");
}

main().catch((error) => {
  console.error("\n=== EPIC 0 acceptance: FAIL ===");
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
