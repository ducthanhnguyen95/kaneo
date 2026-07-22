import { client } from "@kaneo/libs";
import type { ProjectRole } from "@/types/project-member";
import { throwProjectMemberRequestError } from "./project-member-request-error";

export type UpdateProjectMemberRoleRequest = {
  projectId: string;
  userId: string;
  role: ProjectRole;
};

async function updateProjectMemberRole({
  projectId,
  userId,
  role,
}: UpdateProjectMemberRoleRequest) {
  const response = await client.project[":id"].members[":userId"].$patch({
    param: { id: projectId, userId },
    json: { role },
  });

  if (!response.ok) {
    await throwProjectMemberRequestError(response);
  }

  return response.json();
}

export default updateProjectMemberRole;
