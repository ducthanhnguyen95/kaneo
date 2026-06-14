import { getApiUrl } from "@/fetchers/get-api-url";
import type { JiraCredentialStatus } from "./get-jira-credential-status";

export type SaveJiraCredentialRequest = {
  siteUrl: string;
  jiraEmail: string;
  apiToken: string;
};

async function saveJiraCredential(
  json: SaveJiraCredentialRequest,
): Promise<JiraCredentialStatus> {
  const response = await fetch(getApiUrl("/jira/credential"), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(json),
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as JiraCredentialStatus;
}

export default saveJiraCredential;
