import { getApiUrl } from "@/fetchers/get-api-url";

type LookupType = "projects" | "issue_types";

type LookupState = {
  status: "pending" | "processing" | "done" | "error";
  result: unknown;
  error: string | null;
};

const POLL_INTERVAL_MS = 1200;
const POLL_TIMEOUT_MS = 30_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run a Jira lookup via the async pull model: enqueue a request on the API,
 * then poll until the worker has resolved it (or it errors / times out). The
 * worker is the only component that reaches Jira, so this works even when the
 * worker runs behind NAT.
 */
export async function runJiraLookup<T>(input: {
  type: LookupType;
  projectKey?: string;
  siteUrl?: string;
}): Promise<T> {
  const createRes = await fetch(getApiUrl("/jira/lookups"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  if (!createRes.ok) {
    throw new Error(await createRes.text());
  }

  const { id } = (await createRes.json()) as { id: string };

  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);

    const pollRes = await fetch(getApiUrl(`/jira/lookups/${id}`), {
      credentials: "include",
    });
    if (!pollRes.ok) {
      throw new Error(await pollRes.text());
    }

    const state = (await pollRes.json()) as LookupState;
    if (state.status === "done") {
      return state.result as T;
    }
    if (state.status === "error") {
      throw new Error(state.error ?? "Jira lookup failed");
    }
  }

  throw new Error("Timed out waiting for Jira. Is the Jira worker running?");
}
