import { client } from "@kaneo/libs";
import type { InferRequestType } from "hono/client";

export type UnfollowTaskRequest = InferRequestType<
  (typeof client)["task"][":id"]["unfollow"]["$post"]
>["param"];

async function unfollowTask(taskId: string) {
  const response = await client.task[":id"].unfollow.$post({
    param: { id: taskId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  const data = await response.json();

  return data;
}

export default unfollowTask;
