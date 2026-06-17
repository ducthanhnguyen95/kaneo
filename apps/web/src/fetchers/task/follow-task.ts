import { client } from "@kaneo/libs";
import type { InferRequestType } from "hono/client";

export type FollowTaskRequest = InferRequestType<
  (typeof client)["task"][":id"]["follow"]["$post"]
>["param"];

async function followTask(taskId: string) {
  const response = await client.task[":id"].follow.$post({
    param: { id: taskId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  const data = await response.json();

  return data;
}

export default followTask;
