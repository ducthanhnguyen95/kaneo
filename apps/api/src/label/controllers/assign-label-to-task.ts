import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { labelTable, projectTable, taskTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { syncLabelToGitea } from "../../plugins/gitea/utils/sync-label-to-gitea";
import { syncLabelToGitHub } from "../../plugins/github/utils/sync-label-to-github";

async function assignLabelToTask(id: string, taskId: string, userId: string) {
  const label = await db.query.labelTable.findFirst({
    where: (label, { eq }) => eq(label.id, id),
  });

  if (!label) {
    throw new HTTPException(404, {
      message: "Label not found",
    });
  }

  const [task] = await db
    .select({
      id: taskTable.id,
      projectId: taskTable.projectId,
      workspaceId: projectTable.workspaceId,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(eq(taskTable.id, taskId))
    .limit(1);

  if (!task) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  if (label.workspaceId && label.workspaceId !== task.workspaceId) {
    throw new HTTPException(400, {
      message: "Label and task must belong to the same workspace",
    });
  }

  if (label.taskId === taskId) {
    return label;
  }

  // A label ID can point either to the workspace catalog row or to another
  // task's assignment row. Assignments are independent rows, so attaching a
  // label must clone its value instead of moving the source row to a new task.
  const [insertedLabel] = await db
    .insert(labelTable)
    .values({
      name: label.name,
      color: label.color,
      taskId,
      workspaceId: task.workspaceId,
    })
    .onConflictDoNothing({
      target: [labelTable.taskId, labelTable.name],
    })
    .returning();

  const assignedLabel =
    insertedLabel ??
    (await db.query.labelTable.findFirst({
      where: and(
        eq(labelTable.taskId, taskId),
        eq(labelTable.name, label.name),
      ),
    }));

  if (!assignedLabel) {
    throw new HTTPException(500, {
      message: "Failed to attach label to task",
    });
  }

  if (!insertedLabel) {
    return assignedLabel;
  }

  syncLabelToGitHub(taskId, assignedLabel.name, assignedLabel.color).catch(
    (error) => {
      console.error("Failed to sync label to GitHub:", error);
    },
  );
  syncLabelToGitea(taskId, assignedLabel.name, assignedLabel.color).catch(
    (error) => {
      console.error("Failed to sync label to Gitea:", error);
    },
  );

  await publishEvent("task.label_assigned", {
    label: assignedLabel,
    task,
    projectId: task.projectId,
    taskId: task.id,
    userId,
    type: "label_assigned",
  });

  return assignedLabel;
}

export default assignLabelToTask;
