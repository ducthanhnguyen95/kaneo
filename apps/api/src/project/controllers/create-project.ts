import { asc } from "drizzle-orm";
import db from "../../database";
import {
  columnTable,
  projectMemberTable,
  projectTable,
  slackReminderSettingTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { insertProjectMemberAudit } from "../../project-member/audit";

export const DEFAULT_PROJECT_COLUMNS = [
  { name: "To Do", slug: "to-do", position: 0, isFinal: false },
  { name: "In Progress", slug: "in-progress", position: 1, isFinal: false },
  { name: "In Review", slug: "in-review", position: 2, isFinal: false },
  { name: "Done", slug: "done", position: 3, isFinal: true },
] as const;

async function createProject(
  workspaceId: string,
  name: string,
  icon: string,
  slug: string,
  userId: string,
) {
  const createdProject = await db.transaction(async (tx) => {
    const oldestSetting = await tx
      .select({ id: slackReminderSettingTable.id })
      .from(slackReminderSettingTable)
      .orderBy(asc(slackReminderSettingTable.createdAt))
      .limit(1);
    const slackReminderSettingId = oldestSetting[0]?.id;

    const [created] = await tx
      .insert(projectTable)
      .values({
        workspaceId,
        name,
        icon,
        slug,
        slackReminderSettingId,
      })
      .returning({
        id: projectTable.id,
        workspaceId: projectTable.workspaceId,
        slug: projectTable.slug,
        icon: projectTable.icon,
        name: projectTable.name,
        description: projectTable.description,
        createdAt: projectTable.createdAt,
        isPublic: projectTable.isPublic,
        archivedAt: projectTable.archivedAt,
      });

    if (created) {
      const [creatorMembership] = await tx
        .insert(projectMemberTable)
        .values({
          projectId: created.id,
          userId,
          role: "pm",
        })
        .returning();

      if (!creatorMembership) {
        throw new Error("Failed to create the project PM membership");
      }

      await insertProjectMemberAudit(tx, {
        action: "project.member_added",
        projectId: created.id,
        actorUserId: userId,
        targetUserId: userId,
        entityId: creatorMembership.id,
        oldRole: null,
        newRole: "pm",
        snapshot: creatorMembership,
      });

      for (const col of DEFAULT_PROJECT_COLUMNS) {
        await tx.insert(columnTable).values({
          projectId: created.id,
          name: col.name,
          slug: col.slug,
          position: col.position,
          isFinal: col.isFinal,
        });
      }
    }

    return created;
  });

  if (createdProject) {
    await publishEvent("project.created", {
      workspaceId,
      projectId: createdProject.id,
      userId,
      entityId: createdProject.id,
      entityName: createdProject.name,
      snapshot: createdProject,
    });
  }

  return createdProject;
}

export default createProject;
