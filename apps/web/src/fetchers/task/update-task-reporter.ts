import { client } from "@kaneo/libs";

async function updateTaskReporter(taskId: string, reporterId: string) {
  const response = await client.task.reporter[":id"].$put({
    param: { id: taskId },
    json: { reporterId },
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return response.json();
}

export default updateTaskReporter;
