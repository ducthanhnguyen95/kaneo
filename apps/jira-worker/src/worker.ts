import { workerConfig } from "./config";
import { routeOperation } from "./handlers";
import { processLookup } from "./handlers/lookup";
import { kaneoApi } from "./lib/api-client";
import { computeBackoffMs } from "./lib/retry";
import { sendDeadLetterAlert } from "./lib/slack-alert";
import type { OutboxItem } from "./types";

async function deadLetter(
  item: OutboxItem,
  error: string,
  issueKey?: string | null,
): Promise<void> {
  // ALERT-1: surface the dead-letter to Slack before recording it, so an
  // operator can act even if the API call below races a shutdown.
  await sendDeadLetterAlert({ item, reason: error, issueKey });
  await kaneoApi.dead(item.id, error);
}

let stopping = false;
let activeItem: Promise<void> | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processItem(item: OutboxItem): Promise<void> {
  console.log(
    `[jira-worker] ${workerConfig.workerId} processing ${item.id} (op=${item.operation})`,
  );

  const handler = routeOperation(item.operation);
  if (!handler) {
    await deadLetter(item, `No handler for operation "${item.operation}"`);
    return;
  }

  try {
    const result = await handler(item);
    if (result.status === "done") {
      await kaneoApi.complete(item.id);
    } else if (result.status === "dead") {
      await deadLetter(item, result.error, result.issueKey);
    } else {
      // Retry vs dead-letter-on-exhaustion is decided server-side; the worker
      // reports the failure plus a backoff (honoring Retry-After when set).
      const delay = result.retryDelayMs ?? computeBackoffMs(item.attempts);
      const outcome = await kaneoApi.retry(item.id, result.error, delay);
      if (outcome === "dead") {
        await sendDeadLetterAlert({ item, reason: result.error });
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const outcome = await kaneoApi.retry(
      item.id,
      message,
      computeBackoffMs(item.attempts),
    );
    if (outcome === "dead") {
      await sendDeadLetterAlert({ item, reason: message });
    }
  }
}

export async function startWorker(): Promise<void> {
  if (!workerConfig.serviceToken) {
    throw new Error(
      "JIRA_WORKER_SERVICE_TOKEN is required to authenticate with the Kaneo API",
    );
  }

  console.log(
    `[jira-worker] started id=${workerConfig.workerId} api=${workerConfig.kaneoApiBaseUrl} poll=${workerConfig.pollIntervalMs}ms`,
  );

  while (!stopping) {
    try {
      const item = await kaneoApi.claimNext(workerConfig.workerId);
      if (item) {
        activeItem = processItem(item);
        await activeItem;
        activeItem = null;
        continue;
      }

      // Interactive lookups (project / issue-type pickers) ride the same pull
      // loop, so the worker never needs an inbound connection from the API.
      const lookup = await kaneoApi.claimNextLookup(workerConfig.workerId);
      if (lookup) {
        activeItem = processLookup(lookup);
        await activeItem;
        activeItem = null;
        continue;
      }

      await sleep(workerConfig.pollIntervalMs);
    } catch (error) {
      console.error("[jira-worker] poll loop error:", error);
      await sleep(workerConfig.pollIntervalMs);
    }
  }

  console.log("[jira-worker] poll loop stopped");
}

export async function stopWorker(): Promise<void> {
  stopping = true;
  if (activeItem) {
    await activeItem.catch(() => undefined);
  }
}
