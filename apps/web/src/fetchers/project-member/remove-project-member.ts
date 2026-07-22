import { client } from "@kaneo/libs";
import { throwProjectMemberRequestError } from "./project-member-request-error";

export type RemoveProjectMemberRequest = {
  projectId: string;
  userId: string;
};

async function removeProjectMember({
  projectId,
  userId,
}: RemoveProjectMemberRequest) {
  const response = await client.project[":id"].members[":userId"].$delete({
    param: { id: projectId, userId },
  });

  if (!response.ok) {
    await throwProjectMemberRequestError(response);
  }

  return response.json();
}

export default removeProjectMember;
