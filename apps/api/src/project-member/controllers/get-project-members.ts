import { requireProjectAccess } from "../../utils/project-access";
import { listProjectMemberViews } from "../service";

async function getProjectMembers(projectId: string, currentUserId: string) {
  const access = await requireProjectAccess(currentUserId, projectId, "view");
  const members = await listProjectMemberViews(projectId);

  return {
    members,
    currentUserRole: access.projectRole,
    canManage: access.canManage,
    pmCount: members.filter((member) => member.role === "pm").length,
  };
}

export default getProjectMembers;
