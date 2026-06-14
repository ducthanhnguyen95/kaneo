import { getApiUrl } from "@/fetchers/get-api-url";

async function deleteJiraCredential(): Promise<{ success: boolean }> {
  const response = await fetch(getApiUrl("/jira/credential"), {
    method: "DELETE",
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return (await response.json()) as { success: boolean };
}

export default deleteJiraCredential;
