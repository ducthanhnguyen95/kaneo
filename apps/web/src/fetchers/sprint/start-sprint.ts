import { client } from "@kaneo/libs";
import type { InferRequestType } from "hono/client";

export type StartSprintRequest = InferRequestType<
  (typeof client)["sprint"][":id"]["start"]["$put"]
>["json"] &
  InferRequestType<(typeof client)["sprint"][":id"]["start"]["$put"]>["param"];

async function startSprint({
  id,
  name,
  goal,
  duration,
  startDate,
  endDate,
}: StartSprintRequest) {
  const response = await client.sprint[":id"].start.$put({
    param: { id },
    json: { name, goal, duration, startDate, endDate },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default startSprint;
