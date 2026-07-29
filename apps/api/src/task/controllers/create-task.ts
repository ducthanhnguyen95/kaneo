import { and, eq, inArray, max } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  columnTable,
  labelTable,
  projectTable,
  taskFollowerTable,
  taskTable,
  userTable,
  workflowStatusTable,
} from "../../database/schema";
import { publishEvent } from "../../events";
import { requireProjectAccess } from "../../utils/project-access";
import { assertProjectParticipant } from "../../utils/project-participant";
import { sendToTaskBot } from "../../utils/task-bot-client";
import {
  assertValidTaskDates,
  assertValidTaskHierarchy,
  assertValidTaskSprint,
  assertValidTaskStatus,
  normalizeStatusString,
  type TaskType,
  VIRTUAL_STATUSES,
} from "../validate-task-fields";
import getNextTaskNumber from "./get-next-task-number";

async function createTask({
  projectId,
  currentUserId,
  userId,
  title,
  status,
  startDate,
  dueDate,
  description,
  priority,
  type = "task",
  parentId,
  labelIds,
  sprintId,
}: {
  projectId: string;
  currentUserId: string;
  userId?: string;
  title: string;
  status: string;
  startDate?: Date;
  dueDate?: Date;
  description?: string;
  priority?: string;
  type?: string;
  parentId?: string | null;
  labelIds?: string[];
  sprintId?: string | null;
}) {
  const resolvedStatus = status || "to-do";
  const resolvedPriority = priority || "no-priority";
  const resolvedType = type || "task";
  const isSystemService = currentUserId === "system-bot";

  let resolvedSprintId = sprintId;
  if (parentId) {
    const parentTask = await db.query.taskTable.findFirst({
      where: eq(taskTable.id, parentId),
      columns: {
        sprintId: true,
      },
    });
    if (parentTask) {
      resolvedSprintId = parentTask.sprintId;
    }
  }

  const resolvedStatusId = await assertValidTaskStatus(
    resolvedStatus,
    projectId,
    resolvedType,
  );
  await assertValidTaskHierarchy(resolvedType, parentId, projectId);
  await assertValidTaskSprint(resolvedSprintId, projectId);
  await assertProjectParticipant(projectId, userId, "Assignee");
  assertValidTaskDates(startDate, dueDate);

  const uniqueLabelIds = [...new Set(labelIds ?? [])];
  const labelsToAssign =
    uniqueLabelIds.length > 0
      ? await db
          .select({
            id: labelTable.id,
            name: labelTable.name,
            color: labelTable.color,
            workspaceId: labelTable.workspaceId,
            sourceProjectId: taskTable.projectId,
          })
          .from(labelTable)
          .leftJoin(taskTable, eq(labelTable.taskId, taskTable.id))
          .where(inArray(labelTable.id, uniqueLabelIds))
      : [];

  if (labelsToAssign.length !== uniqueLabelIds.length) {
    throw new HTTPException(404, {
      message: "One or more labels were not found",
    });
  }

  const [targetProject] = await db
    .select({ workspaceId: projectTable.workspaceId })
    .from(projectTable)
    .where(eq(projectTable.id, projectId))
    .limit(1);

  if (!targetProject) {
    throw new HTTPException(404, { message: "Project not found" });
  }

  for (const label of labelsToAssign) {
    if (label.workspaceId !== targetProject.workspaceId) {
      throw new HTTPException(400, {
        message: "Label and task must belong to the same workspace",
      });
    }

    // Catalog labels are workspace-scoped. Assignment rows inherit the
    // source task's project scope and must not be usable as an oracle for a
    // project the caller cannot see.
    if (label.sourceProjectId && !isSystemService) {
      await requireProjectAccess(currentUserId, label.sourceProjectId, "view");
    }
  }

  const isStandaloneTask = resolvedType === "task" && !parentId;
  const standaloneWarning = isStandaloneTask
    ? "Task không thuộc Story hoặc Epic nào. Gán vào một Story để tổ chức công việc tốt hơn."
    : undefined;

  const [assignee] = await db
    .select({ name: userTable.name })
    .from(userTable)
    .where(eq(userTable.id, userId ?? ""));

  const isVirtual = VIRTUAL_STATUSES.includes(resolvedStatusId as any);
  const statusDbId = isVirtual ? null : resolvedStatusId;

  // Resolve status name string if resolvedStatusId is a UUID
  let statusName = resolvedStatus;
  if (!isVirtual) {
    const statusRow = await db.query.workflowStatusTable.findFirst({
      where: eq(workflowStatusTable.id, resolvedStatusId),
    });
    if (statusRow) {
      statusName = statusRow.name;
    }
  }

  const [maxPositionResult] = await db
    .select({ maxPosition: max(taskTable.position) })
    .from(taskTable)
    .where(
      and(
        eq(taskTable.projectId, projectId),
        statusDbId
          ? eq(taskTable.statusId, statusDbId)
          : eq(taskTable.status, statusName),
      ),
    );

  const nextPosition = (maxPositionResult?.maxPosition ?? 0) + 1;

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

  let createdTask: typeof taskTable.$inferSelect | undefined;
  const MAX_RETRIES = 5;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const nextTaskNumber = await getNextTaskNumber(projectId);
    try {
      [createdTask] = await db
        .insert(taskTable)
        .values({
          projectId,
          userId: userId || null,
          reporterId: isSystemService ? null : currentUserId,
          title: title || "",
          status: statusName,
          statusId: statusDbId,
          columnId: resolvedColumnId,
          startDate: startDate || null,
          dueDate: dueDate || null,
          description: description || "",
          priority: resolvedPriority,
          type: resolvedType,
          parentId: parentId || null,
          sprintId: resolvedSprintId || null,
          number: nextTaskNumber + 1,
          position: nextPosition,
        })
        .returning();
      break;
    } catch (err) {
      // Unique constraint violation on (project_id, number) — retry with fresh number
      const isUniqueViolation =
        err instanceof Error &&
        "code" in err &&
        (err as { code: string }).code === "23505";
      if (isUniqueViolation && attempt < MAX_RETRIES - 1) {
        continue;
      }
      throw err;
    }
  }

  if (!createdTask) {
    throw new HTTPException(500, {
      message: "Failed to create task",
    });
  }

  // Tự động thêm người tạo làm follower cho task (BR-01, BR-03)
  if (!isSystemService) {
    await db
      .insert(taskFollowerTable)
      .values({
        taskId: createdTask.id,
        userId: currentUserId,
      })
      .catch((err) => {
        console.error("Lỗi khi tự động thêm follower cho task:", err);
      });
  }

  // Gán nhãn dán cho task mới tạo (TASK-02)
  if (labelsToAssign.length > 0) {
    for (const label of labelsToAssign) {
      await db
        .insert(labelTable)
        .values({
          name: label.name,
          color: label.color,
          taskId: createdTask.id,
          workspaceId: targetProject.workspaceId,
        })
        .onConflictDoNothing({
          target: [labelTable.taskId, labelTable.name],
        })
        .catch((err) => {
          console.error("Lỗi khi gán nhãn dán cho task:", err);
        });
    }
  }

  await publishEvent("task.created", {
    ...createdTask,
    taskId: createdTask.id,
    userId: createdTask.userId ?? "",
    currentUserId: currentUserId,
    type: "created",
    content: null,
  });

  sendToTaskBot("task.created", {
    ...createdTask,
    currentUserId,
  }).catch((err) => {
    console.error("Lỗi khi gửi thông báo tới task-bot:", err);
  });

  return {
    ...createdTask,
    type: createdTask.type as TaskType,
    assigneeName: assignee?.name,
    ...(standaloneWarning ? { warning: standaloneWarning } : {}),
  };
}

export default createTask;
