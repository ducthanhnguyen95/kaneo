import { eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { projectTable, sprintTable } from "../../database/schema";
import { publishEvent } from "../../events";

// BR-02: clicking "Create sprint" instantly persists a new sprint in the
// "planned" state, without any confirmation form.
// BR-03: default name = `${project.name} Sprint ${x}` where x is a per-project
// counter that only ever increases (kept on project.sprintSeq), so numbers stay
// unique even after sprints are deleted.
async function createSprint(projectId: string, currentUserId: string) {
  const [project] = await db
    .update(projectTable)
    .set({ sprintSeq: sql`${projectTable.sprintSeq} + 1` })
    .where(eq(projectTable.id, projectId))
    .returning({
      name: projectTable.name,
      sprintSeq: projectTable.sprintSeq,
    });

  if (!project) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  const [created] = await db
    .insert(sprintTable)
    .values({
      projectId,
      name: `${project.name} Sprint ${project.sprintSeq}`,
      status: "planned",
    })
    .returning();

  if (!created) {
    throw new HTTPException(500, { message: "Failed to create sprint" });
  }

  await publishEvent("sprintCreated", {
    sprintId: created.id,
    projectId: created.projectId,
    name: created.name,
    userId: currentUserId,
    snapshot: created,
  });

  return created;
}

export default createSprint;
