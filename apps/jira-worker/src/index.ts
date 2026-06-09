import { startWorker, stopWorker } from "./worker";

async function main(): Promise<void> {
  let shuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[jira-worker] received ${signal}, shutting down...`);
    await stopWorker();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await startWorker();
}

main().catch((error) => {
  console.error("[jira-worker] fatal error:", error);
  process.exit(1);
});
