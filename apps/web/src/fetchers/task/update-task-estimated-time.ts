import { client } from "@kaneo/libs";

async function updateTaskEstimatedTime(
  taskId: string,
  estimatedTime: number | null,
) {
  const response = await client.task["estimated-time"][":id"].$put({
    param: { id: taskId },
    json: { estimatedTime },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default updateTaskEstimatedTime;
