import { requireProjectAccess } from "../../utils/project-access";
import { listAvailableProjectMembers } from "../service";

async function getAvailableProjectMembers(
  projectId: string,
  currentUserId: string,
) {
  const access = await requireProjectAccess(currentUserId, projectId, "manage");

  return listAvailableProjectMembers(projectId, access.workspaceId);
}

export default getAvailableProjectMembers;
