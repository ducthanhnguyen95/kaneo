import { client } from "@kaneo/libs";

async function getSprints(projectId: string) {
  const response = await client.sprint[":projectId"].$get({
    param: { projectId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default getSprints;
