import { client } from "@kaneo/libs";
import { throwProjectMemberRequestError } from "./project-member-request-error";

async function getAvailableProjectMembers(projectId: string) {
  const response = await client.project[":id"].members.available.$get({
    param: { id: projectId },
  });

  if (!response.ok) {
    await throwProjectMemberRequestError(response);
  }

  return response.json();
}

export default getAvailableProjectMembers;
