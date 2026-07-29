import { eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  columnTable,
  projectTable,
  sprintTable,
  taskTable,
  workflowStatusTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { assertProjectParticipant } from "../../utils/project-participant";
import {
  assertValidTaskDates,
  assertValidTaskHierarchy,
  assertValidTaskSprint,
  assertValidTaskStatus,
  normalizeStatusString,
  type TaskType,
  VIRTUAL_STATUSES,
} from "../validate-task-fields";

async function updateTask(
  id: string,
  title: string,
  status: string,
  startDate: Date | undefined,
  dueDate: Date | undefined,
  projectId: string,
  description: string,
  priority: string,
  position: number,
  userId?: string,
  currentUserId?: string,
  type?: string,
  parentId?: string | null,
  sprintId?: string | null,
) {
  const existingTask = await db.query.taskTable.findFirst({
    where: eq(taskTable.id, id),
  });

  if (!existingTask) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  if (projectId !== existingTask.projectId) {
    throw new HTTPException(400, {
      message: "Use the move task action to change a task's project",
    });
  }

  await assertValidTaskStatus(status, projectId);

  const resolvedType = type !== undefined ? type : existingTask.type;
  const resolvedParentId =
    parentId !== undefined ? parentId : existingTask.parentId;
  const resolvedSprintId =
    sprintId !== undefined ? sprintId : existingTask.sprintId;

  const resolvedStatusId = await assertValidTaskStatus(
    status,
    projectId,
    resolvedType,
  );
  await assertValidTaskHierarchy(resolvedType, resolvedParentId, projectId);
  await assertValidTaskSprint(resolvedSprintId, projectId);
  await assertProjectParticipant(projectId, userId, "Assignee");
  assertValidTaskDates(startDate, dueDate);

  const isVirtual = VIRTUAL_STATUSES.includes(resolvedStatusId as any);
  const statusDbId = isVirtual ? null : resolvedStatusId;

  let statusName = status;
  if (!isVirtual) {
    const statusRow = await db.query.workflowStatusTable.findFirst({
      where: eq(workflowStatusTable.id, resolvedStatusId),
    });
    if (statusRow) {
      statusName = statusRow.name;
    }
  }

  // Resolve matching columnId
  const columnsList = await db
    .select()
    .from(columnTable)
    .where(eq(columnTable.projectId, projectId));
  const matchingColumn = columnsList.find(
    (col) =>
      normalizeStatusString(col.name) === normalizeStatusString(statusName) ||
      normalizeStatusString(col.slug) === normalizeStatusString(statusName),
  );
  const resolvedColumnId = matchingColumn?.id ?? null;

  const [updatedTask] = await db
    .update(taskTable)
    .set({
      title,
      status: statusName,
      statusId: statusDbId,
      columnId: resolvedColumnId,
      startDate: startDate || null,
      dueDate: dueDate || null,
      projectId,
      description,
      priority,
      position,
      userId: userId || null,
      ...(type !== undefined ? { type } : {}),
      ...(parentId !== undefined ? { parentId: parentId || null } : {}),
      ...(sprintId !== undefined ? { sprintId: sprintId || null } : {}),
    })
    .where(eq(taskTable.id, id))
    .returning();

  if (!updatedTask) {
    throw new HTTPException(500, {
      message: "Failed to update task",
    });
  }

  if (existingTask.status !== status) {
    await publishEvent("task.status_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldStatus: existingTask.status,
      newStatus: status,
      title: updatedTask.title,
      assigneeId: updatedTask.userId,
      type: "status_changed",
    });

    await publishEvent("task-relation.refresh", {
      projectId: updatedTask.projectId,
      userId: currentUserId,
    });
  }

  // Emit granular field-change events so integrations (e.g. Jira sync) react to
  // edits made through the full task editor, mirroring the inline controllers.
  if ((existingTask.priority || "") !== (updatedTask.priority || "")) {
    await publishEvent("task.priority_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldPriority: existingTask.priority ?? "",
      newPriority: updatedTask.priority ?? "",
      title: updatedTask.title,
    });
  }

  if (
    (existingTask.startDate?.getTime() ?? null) !==
    (updatedTask.startDate?.getTime() ?? null)
  ) {
    await publishEvent("task.start_date_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldStartDate: existingTask.startDate ?? null,
      newStartDate: updatedTask.startDate ?? null,
      title: updatedTask.title,
    });
  }

  if (
    (existingTask.dueDate?.getTime() ?? null) !==
    (updatedTask.dueDate?.getTime() ?? null)
  ) {
    await publishEvent("task.due_date_changed", {
      taskId: updatedTask.id,
      projectId: updatedTask.projectId,
      userId: currentUserId,
      oldDueDate: existingTask.dueDate ?? null,
      newDueDate: updatedTask.dueDate ?? null,
      title: updatedTask.title,
    });
  }

  if ((existingTask.userId || null) !== (updatedTask.userId || null)) {
    if (updatedTask.userId) {
      await publishEvent("task.assignee_changed", {
        taskId: updatedTask.id,
        projectId: updatedTask.projectId,
        userId: currentUserId,
        oldAssignee: existingTask.userId,
        newAssigneeId: updatedTask.userId,
        title: updatedTask.title,
        type: "assignee_changed",
      });
    } else {
      await publishEvent("task.unassigned", {
        taskId: updatedTask.id,
        projectId: updatedTask.projectId,
        userId: currentUserId,
        title: updatedTask.title,
        type: "unassigned",
      });
    }
  }

  const changes: Record<string, { oldValue: string; newValue: string }> = {};

  if (existingTask.title !== updatedTask.title) {
    changes.title = {
      oldValue: existingTask.title || "",
      newValue: updatedTask.title || "",
    };
  }
  if ((existingTask.description || "") !== (updatedTask.description || "")) {
    changes.description = {
      oldValue: existingTask.description || "",
      newValue: updatedTask.description || "",
    };
  }
  if ((existingTask.priority || "") !== (updatedTask.priority || "")) {
    changes.priority = {
      oldValue: existingTask.priority || "",
      newValue: updatedTask.priority || "",
    };
  }
  const oldStartDate = existingTask.startDate
    ? new Date(existingTask.startDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  const newStartDate = updatedTask.startDate
    ? new Date(updatedTask.startDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  if (oldStartDate !== newStartDate) {
    changes.startDate = { oldValue: oldStartDate, newValue: newStartDate };
  }

  const oldDueDate = existingTask.dueDate
    ? new Date(existingTask.dueDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  const newDueDate = updatedTask.dueDate
    ? new Date(updatedTask.dueDate).toLocaleDateString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
      })
    : "";
  if (oldDueDate !== newDueDate) {
    changes.dueDate = { oldValue: oldDueDate, newValue: newDueDate };
  }

  const [project] = await db
    .select({ workspaceId: projectTable.workspaceId })
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);
  const workspaceId = project?.workspaceId;

  if (existingTask.parentId !== updatedTask.parentId) {
    let oldParentTitle = null;
    if (existingTask.parentId) {
      const [oldParent] = await db
        .select({ title: taskTable.title })
        .from(taskTable)
        .where(eq(taskTable.id, existingTask.parentId))
        .limit(1);
      oldParentTitle = oldParent?.title || null;
    }
    let newParentTitle = null;
    if (updatedTask.parentId) {
      const [newParent] = await db
        .select({ title: taskTable.title })
        .from(taskTable)
        .where(eq(taskTable.id, updatedTask.parentId))
        .limit(1);
      newParentTitle = newParent?.title || null;
    }
    await publishEvent("task.parent_changed", {
      workspaceId,
      projectId,
      userId: currentUserId,
      taskId: updatedTask.id,
      entityId: updatedTask.id,
      entityName: updatedTask.title,
      oldParentId: existingTask.parentId,
      newParentId: updatedTask.parentId,
      oldParentTitle,
      newParentTitle,
    });
  }

  if (existingTask.sprintId !== updatedTask.sprintId) {
    let oldSprintName = null;
    if (existingTask.sprintId) {
      const [oldSprint] = await db
        .select({ name: sprintTable.name })
        .from(sprintTable)
        .where(eq(sprintTable.id, existingTask.sprintId))
        .limit(1);
      oldSprintName = oldSprint?.name || null;
    }
    let newSprintName = null;
    if (updatedTask.sprintId) {
      const [newSprint] = await db
        .select({ name: sprintTable.name })
        .from(sprintTable)
        .where(eq(sprintTable.id, updatedTask.sprintId))
        .limit(1);
      newSprintName = newSprint?.name || null;
    }
    await publishEvent("task.sprint_changed", {
      workspaceId,
      projectId,
      userId: currentUserId,
      taskId: updatedTask.id,
      entityId: updatedTask.id,
      entityName: updatedTask.title,
      oldSprintId: existingTask.sprintId,
      newSprintId: updatedTask.sprintId,
      oldSprintName,
      newSprintName,
    });
  }

  await publishEvent("task.updated", {
    taskId: updatedTask.id,
    projectId: updatedTask.projectId,
    title: updatedTask.title,
    status: updatedTask.status,
    userId: currentUserId,
    changes: Object.keys(changes).length > 0 ? changes : undefined,
  });

  return {
    ...updatedTask,
    type: updatedTask.type as TaskType,
  };
}

export default updateTask;
