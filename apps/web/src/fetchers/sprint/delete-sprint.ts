import { client } from "@kaneo/libs";
import type { InferRequestType } from "hono/client";

type DeleteType = (typeof client)["sprint"][":id"]["$delete"];

export type DeleteSprintRequest = InferRequestType<DeleteType>["param"];

async function deleteSprint({ id }: DeleteSprintRequest) {
  const response = await client.sprint[":id"].$delete({
    param: { id },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error);
  }

  return response.json();
}

export default deleteSprint;
