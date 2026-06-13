import { getApiUrl } from "@/fetchers/get-api-url";

export type JiraCredentialStatus = {
  connected: boolean;
  siteUrl: string | null;
  jiraEmail: string | null;
  isValid: boolean;
  displayName: string | null;
  jiraAccountId: string | null;
  lastValidatedAt: string | null;
  lastError: string | null;
};

async function getJiraCredentialStatus(): Promise<JiraCredentialStatus> {
  const response = await fetch(getApiUrl("/jira/credential"), {
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as JiraCredentialStatus;
}

export default getJiraCredentialStatus;
