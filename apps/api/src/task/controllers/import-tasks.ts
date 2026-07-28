import { and, eq } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  projectTable,
  taskFollowerTable,
  taskTable,
  workflowStatusTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { assertProjectParticipant } from "../../utils/project-participant";
import {
  assertValidTaskDates,
  assertValidTaskStatus,
  coercePriority,
  coerceStatus,
  getValidTaskStatuses,
  VIRTUAL_STATUSES,
} from "../validate-task-fields";
import getNextTaskNumber from "./get-next-task-number";

export type ImportTask = {
  title: string;
  description?: string;
  status: string;
  priority?: string;
  startDate?: string | null;
  dueDate?: string | null;
  userId?: string | null;
};

async function importTasks(
  projectId: string,
  tasksToImport: ImportTask[],
  currentUserId?: string,
) {
  const project = await db.query.projectTable.findFirst({
    where: eq(projectTable.id, projectId),
  });

  if (!project) {
    throw new HTTPException(404, {
      message: "Project not found",
    });
  }

  let taskNumber = await getNextTaskNumber(projectId);
  const validStatuses = await getValidTaskStatuses(projectId);

  for (const assigneeId of new Set(
    tasksToImport.map((task) => task.userId).filter(Boolean),
  )) {
    await assertProjectParticipant(projectId, assigneeId, "Assignee");
  }

  const results = [];

  for (const taskData of tasksToImport) {
    try {
      const { status, warning: statusWarning } = coerceStatus(
        taskData.status,
        validStatuses,
      );
      const { priority, warning: priorityWarning } = coercePriority(
        taskData.priority || "low",
      );
      const warnings = [statusWarning, priorityWarning].filter(Boolean);
      const startDate = taskData.startDate
        ? new Date(taskData.startDate)
        : null;
      const dueDate = taskData.dueDate ? new Date(taskData.dueDate) : null;
      assertValidTaskDates(startDate, dueDate);

      const resolvedStatusId = await assertValidTaskStatus(
        status,
        projectId,
        "task",
      );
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

      const [createdTask] = await db
        .insert(taskTable)
        .values({
          projectId,
          userId: taskData.userId || null,
          reporterId: currentUserId || null,
          title: taskData.title,
          status: statusName,
          statusId: statusDbId,
          columnId: null,
          startDate,
          dueDate,
          description: taskData.description || "",
          priority,
          number: ++taskNumber,
        })
        .returning();

      if (createdTask) {
        if (currentUserId) {
          await db
            .insert(taskFollowerTable)
            .values({
              taskId: createdTask.id,
              userId: currentUserId,
            })
            .catch((err) => {
              console.error("Lỗi khi thêm follower khi import task:", err);
            });
        }

        await publishEvent("task.created", {
          ...createdTask,
          taskId: createdTask.id,
          userId: createdTask.userId ?? "",
          currentUserId: currentUserId ?? "",
          type: "create",
          content: "imported the task",
        });

        results.push({
          success: true,
          task: createdTask,
          ...(warnings.length > 0 && { warnings }),
        });
      } else {
        results.push({
          success: false,
          error: "Failed to create task",
          task: taskData,
        });
      }
    } catch (error) {
      if (error instanceof HTTPException) {
        throw error;
      }
      results.push({
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
        task: taskData,
      });
    }
  }

  return {
    importedAt: new Date().toISOString(),
    project: {
      id: project.id,
      name: project.name,
      slug: project.slug,
    },
    results: {
      total: tasksToImport.length,
      successful: results.filter((r) => r.success).length,
      failed: results.filter((r) => !r.success).length,
      tasks: results,
    },
  };
}

export default importTasks;
