import { client } from "@kaneo/libs";

async function getTasks(projectId: string, options?: { types?: string }) {
  const response = await client.task.tasks[":projectId"].$get({
    param: { projectId },
    query: options,
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  const json = await response.json();

  return json.data;
}

export default getTasks;
