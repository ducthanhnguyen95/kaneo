import { and, eq, inArray } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  labelTable,
  projectTable,
  taskTable,
  workflowStatusTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { requireProjectAccess } from "../../utils/project-access";
import { assertProjectParticipant } from "../../utils/project-participant";
import {
  assertValidPriority,
  assertValidTaskDates,
  resolveTaskStatus,
  taskStatusesEqual,
} from "../validate-task-fields";

type BulkOperation =
  | "updateStatus"
  | "updatePriority"
  | "updateAssignee"
  | "delete"
  | "addLabel"
  | "removeLabel"
  | "updateDueDate";

async function bulkUpdateTasks({
  taskIds,
  operation,
  value,
  userId,
}: {
  taskIds: string[];
  operation: BulkOperation;
  value?: string | null;
  userId: string;
}) {
  const tasks = await db
    .select({
      id: taskTable.id,
      projectId: taskTable.projectId,
      workspaceId: projectTable.workspaceId,
      startDate: taskTable.startDate,
      type: taskTable.type,
      title: taskTable.title,
      status: taskTable.status,
      statusName: workflowStatusTable.name,
      assigneeId: taskTable.userId,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .leftJoin(
      workflowStatusTable,
      eq(taskTable.statusId, workflowStatusTable.id),
    )
    .where(inArray(taskTable.id, taskIds));

  const requestedTaskIds = [...new Set(taskIds)];

  if (tasks.length === 0) {
    throw new HTTPException(404, {
      message: "No tasks found",
    });
  }

  if (tasks.length !== requestedTaskIds.length) {
    throw new HTTPException(404, {
      message: "One or more tasks were not found",
    });
  }

  const workspaceIds = [...new Set(tasks.map((t) => t.workspaceId))];

  if (workspaceIds.length > 1) {
    throw new HTTPException(400, {
      message: "All tasks must belong to the same workspace",
    });
  }

  const workspaceId = workspaceIds[0];

  if (!workspaceId) {
    throw new HTTPException(400, {
      message: "Could not determine workspace",
    });
  }

  const projectIds = [...new Set(tasks.map((task) => task.projectId))];
  for (const projectId of projectIds) {
    await requireProjectAccess(userId, projectId, "view");
  }

  const foundIds = tasks.map((t) => t.id);
  let updatedCount = 0;

  switch (operation) {
    case "updateStatus": {
      if (!value) {
        throw new HTTPException(400, { message: "Status value is required" });
      }
      for (const projectId of projectIds) {
        const projectTasks = tasks.filter((t) => t.projectId === projectId);

        for (const task of projectTasks) {
          const resolvedStatus = await resolveTaskStatus(
            value,
            projectId,
            task.type,
          );
          const oldStatusName = task.statusName ?? task.status;

          await db
            .update(taskTable)
            .set({
              status: resolvedStatus.name,
              statusId: resolvedStatus.id,
              columnId: null,
            })
            .where(eq(taskTable.id, task.id));

          updatedCount++;

          if (!taskStatusesEqual(oldStatusName, resolvedStatus.name)) {
            await publishEvent("task.status_changed", {
              taskId: task.id,
              projectId,
              userId,
              oldStatus: oldStatusName,
              newStatus: resolvedStatus.name,
              title: task.title,
              assigneeId: task.assigneeId,
              type: "status_changed",
            });
          }
        }

        await publishEvent("task-relation.refresh", {
          projectId,
          userId,
        });
      }
      break;
    }

    case "updatePriority": {
      if (!value) {
        throw new HTTPException(400, { message: "Priority value is required" });
      }
      assertValidPriority(value);

      const result = await db
        .update(taskTable)
        .set({ priority: value })
        .where(inArray(taskTable.id, foundIds));

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        await publishEvent("task.priority_changed", {
          taskId: task.id,
          projectId: task.projectId,
          userId,
          newPriority: value,
          type: "priority_changed",
        });
      }
      break;
    }

    case "updateAssignee": {
      for (const projectId of projectIds) {
        await assertProjectParticipant(projectId, value, "Assignee");
      }

      const result = await db
        .update(taskTable)
        .set({ userId: value || null })
        .where(inArray(taskTable.id, foundIds));

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        const eventType = value ? "task.assignee_changed" : "task.unassigned";
        await publishEvent(eventType, {
          taskId: task.id,
          projectId: task.projectId,
          userId,
          newAssigneeId: value || null,
          type: value ? "assignee_changed" : "unassigned",
        });
      }
      break;
    }

    case "delete": {
      for (const task of tasks) {
        await publishEvent("task.deleted", {
          taskId: task.id,
          projectId: task.projectId,
          userId,
        });
      }

      const result = await db
        .update(taskTable)
        .set({ isDeleted: true, deletedAt: new Date() })
        .where(inArray(taskTable.id, foundIds));

      updatedCount = result.rowCount ?? foundIds.length;
      break;
    }

    case "addLabel": {
      if (!value) {
        throw new HTTPException(400, { message: "Label ID is required" });
      }

      const label = await db.query.labelTable.findFirst({
        where: eq(labelTable.id, value),
      });

      if (!label) {
        throw new HTTPException(404, { message: "Label not found" });
      }
      if (label.workspaceId !== workspaceId) {
        throw new HTTPException(400, {
          message: "Label and tasks must belong to the same workspace",
        });
      }
      if (label.taskId) {
        const [sourceTask] = await db
          .select({ projectId: taskTable.projectId })
          .from(taskTable)
          .where(eq(taskTable.id, label.taskId))
          .limit(1);

        if (!sourceTask) {
          throw new HTTPException(404, { message: "Label source not found" });
        }

        await requireProjectAccess(userId, sourceTask.projectId, "view");
      }

      for (const task of tasks) {
        const existingAssignment = await db.query.labelTable.findFirst({
          where: and(
            eq(labelTable.name, label.name),
            eq(labelTable.taskId, task.id),
          ),
        });

        if (!existingAssignment) {
          await db
            .insert(labelTable)
            .values({
              name: label.name,
              color: label.color,
              workspaceId: workspaceId,
              taskId: task.id,
            })
            .onConflictDoNothing({
              target: [labelTable.taskId, labelTable.name],
            });
          updatedCount++;

          await publishEvent("task.label_assigned", {
            projectId: task.projectId,
            taskId: task.id,
            userId,
            type: "label_assigned",
          });
        }
      }
      break;
    }

    case "removeLabel": {
      if (!value) {
        throw new HTTPException(400, { message: "Label ID is required" });
      }
      const result = await db
        .update(labelTable)
        .set({ taskId: null })
        .where(
          and(eq(labelTable.id, value), inArray(labelTable.taskId, foundIds)),
        );

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        await publishEvent("task.label_unassigned", {
          projectId: task.projectId,
          taskId: task.id,
          userId,
          type: "label_unassigned",
        });
      }
      break;
    }

    case "updateDueDate": {
      let parsedDate: Date | null = null;
      if (value) {
        parsedDate = new Date(value);
        if (Number.isNaN(parsedDate.getTime())) {
          throw new HTTPException(400, {
            message: `Invalid date value "${value}"`,
          });
        }
      }

      for (const task of tasks) {
        assertValidTaskDates(task.startDate, parsedDate);
      }

      const result = await db
        .update(taskTable)
        .set({ dueDate: parsedDate })
        .where(inArray(taskTable.id, foundIds));

      updatedCount = result.rowCount ?? foundIds.length;

      for (const task of tasks) {
        await publishEvent("task.due_date_changed", {
          taskId: task.id,
          projectId: task.projectId,
          userId,
          newDueDate: parsedDate,
          type: "due_date_changed",
        });
      }
      break;
    }

    default: {
      throw new HTTPException(400, {
        message: `Unknown operation "${operation}"`,
      });
    }
  }

  return { success: true, updatedCount };
}

export default bulkUpdateTasks;
