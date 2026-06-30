import { client } from "@kaneo/libs";
import type { InferRequestType } from "hono/client";

type PutType = (typeof client)["sprint"][":id"]["complete"]["$put"];

export type CompleteSprintRequest = InferRequestType<PutType>["json"] &
  InferRequestType<PutType>["param"];

async function completeSprint({
  id,
  destinationSprintId,
}: CompleteSprintRequest) {
  const response = await client.sprint[":id"].complete.$put({
    param: { id },
    json: { destinationSprintId },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default completeSprint;
