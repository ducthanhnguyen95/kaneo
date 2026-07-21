import { HTTPException } from "hono/http-exception";
import { getProjectAccess } from "./project-access";

/**
 * Task people fields may reference direct project members or workspace
 * owners/admins, who have an explicit project-wide override. Regular
 * workspace members must first be added to the project.
 */
export async function assertProjectParticipant(
  projectId: string,
  userId: string | null | undefined,
  fieldName = "User",
): Promise<void> {
  if (!userId) return;

  try {
    const access = await getProjectAccess(userId, projectId);
    if (access.canView) return;
  } catch {
    // Convert lookup details to a stable validation error for task forms.
  }

  throw new HTTPException(400, {
    message: `${fieldName} must be a member of this project`,
  });
}
