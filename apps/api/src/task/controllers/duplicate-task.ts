import { and, asc, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, labelTable, taskTable } from "../../database/schema";
import createTask from "./create-task";

async function duplicateTask({
  taskId,
  currentUserId,
}: {
  taskId: string;
  currentUserId: string;
}) {
  const source = await db.query.taskTable.findFirst({
    where: and(eq(taskTable.id, taskId), eq(taskTable.isDeleted, false)),
  });

  if (!source) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  // Clones start in the first workflow column, mirroring Jira behaviour.
  const firstColumn = await db.query.columnTable.findFirst({
    where: eq(columnTable.projectId, source.projectId),
    orderBy: [asc(columnTable.position)],
  });

  const createdTask = await createTask({
    projectId: source.projectId,
    currentUserId,
    title: `CLONE - ${source.title}`,
    description: source.description ?? "",
    status: firstColumn?.slug ?? "to-do",
    priority: source.priority ?? undefined,
    type: source.type ?? "task",
    parentId: source.parentId ?? null,
  });

  // Copy the source task's labels onto the clone.
  const sourceLabels = await db
    .select({
      name: labelTable.name,
      color: labelTable.color,
      workspaceId: labelTable.workspaceId,
    })
    .from(labelTable)
    .where(eq(labelTable.taskId, source.id));

  if (sourceLabels.length > 0) {
    await db
      .insert(labelTable)
      .values(
        sourceLabels.map((label) => ({
          name: label.name,
          color: label.color,
          taskId: createdTask.id,
          workspaceId: label.workspaceId,
        })),
      )
      .onConflictDoNothing({
        target: [labelTable.taskId, labelTable.name],
      });
  }

  return createdTask;
}

export default duplicateTask;
