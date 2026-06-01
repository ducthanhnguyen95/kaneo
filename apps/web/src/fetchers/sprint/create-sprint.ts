import { client } from "@kaneo/libs";

async function createSprint({ projectId }: { projectId: string }) {
  const response = await client.sprint[":projectId"].$post({
    param: { projectId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default createSprint;
