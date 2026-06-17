import { client } from "@kaneo/libs";

async function duplicateTask(taskId: string) {
  const response = await client.task[":id"].duplicate.$post({
    param: { id: taskId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  const data = await response.json();

  return data;
}

export default duplicateTask;
