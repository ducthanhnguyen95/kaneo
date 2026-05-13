import { client } from "@kaneo/libs";

async function updateTaskProgress(taskId: string, progress: number) {
  const response = await client.task.progress[":id"].$put({
    param: { id: taskId },
    json: { progress },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default updateTaskProgress;
