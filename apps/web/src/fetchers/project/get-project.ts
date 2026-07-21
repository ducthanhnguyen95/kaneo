import { client } from "@kaneo/libs";
import { ProjectRequestError } from "./project-request-error";

export type GetProjectRequest = {
  id: string;
  workspaceId: string;
};

async function getProject({ id }: GetProjectRequest) {
  const response = await client.project[":id"].$get({
    param: { id },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new ProjectRequestError(error, response.status);
  }

  const data = await response.json();

  return data;
}

export default getProject;
