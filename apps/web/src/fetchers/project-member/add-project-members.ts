import { client } from "@kaneo/libs";
import { throwProjectMemberRequestError } from "./project-member-request-error";

export type AddProjectMembersRequest = {
  projectId: string;
  userIds: string[];
};

async function addProjectMembers({
  projectId,
  userIds,
}: AddProjectMembersRequest) {
  const response = await client.project[":id"].members.$post({
    param: { id: projectId },
    json: { userIds },
  });

  if (!response.ok) {
    await throwProjectMemberRequestError(response);
  }

  return response.json();
}

export default addProjectMembers;
