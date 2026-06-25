import { asc } from "drizzle-orm";
import db from "../../database";
import {
  columnTable,
  projectTable,
  slackReminderSettingTable,
} from "../../database/schema";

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
) {
  return db.transaction(async (tx) => {
    const oldestSetting = await tx
      .select({ id: slackReminderSettingTable.id })
      .from(slackReminderSettingTable)
      .orderBy(asc(slackReminderSettingTable.createdAt))
      .limit(1);
    const slackReminderSettingId = oldestSetting[0]?.id;

    const [createdProject] = await tx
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

    if (createdProject) {
      for (const col of DEFAULT_PROJECT_COLUMNS) {
        await tx.insert(columnTable).values({
          projectId: createdProject.id,
          name: col.name,
          slug: col.slug,
          position: col.position,
          isFinal: col.isFinal,
        });
      }
    }

    return createdProject;
  });
}

export default createProject;
