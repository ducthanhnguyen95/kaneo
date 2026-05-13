import { client } from "@kaneo/libs";

async function getMyTasks({
  workspaceId,
  includeCompleted = false,
}: {
  workspaceId: string;
  includeCompleted?: boolean;
}) {
  const response = await client.task["my-tasks"][":workspaceId"].$get({
    param: { workspaceId },
    query: { includeCompleted: String(includeCompleted) },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default getMyTasks;
