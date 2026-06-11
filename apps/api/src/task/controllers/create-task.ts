import { and, eq, max } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import { columnTable, taskTable, userTable } from "../../database/schema";
import { publishEvent } from "../../events";
import { sendToTaskBot } from "../../utils/task-bot-client";
import {
  assertValidTaskHierarchy,
  assertValidTaskStatus,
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
}) {
  const resolvedStatus = status || "to-do";
  const resolvedPriority = priority || "no-priority";
  const resolvedType = type || "task";

  await assertValidTaskStatus(resolvedStatus, projectId);
  await assertValidTaskHierarchy(resolvedType, parentId);

  const isStandaloneTask = resolvedType === "task" && !parentId;
  const standaloneWarning = isStandaloneTask
    ? "Task không thuộc Story hoặc Epic nào. Gán vào một Story để tổ chức công việc tốt hơn."
    : undefined;

  const [assignee] = await db
    .select({ name: userTable.name })
    .from(userTable)
    .where(eq(userTable.id, userId ?? ""));

  const column = await db.query.columnTable.findFirst({
    where: and(
      eq(columnTable.projectId, projectId),
      eq(columnTable.slug, resolvedStatus),
    ),
  });

  const [maxPositionResult] = await db
    .select({ maxPosition: max(taskTable.position) })
    .from(taskTable)
    .where(
      and(
        eq(taskTable.projectId, projectId),
        column?.id
          ? eq(taskTable.columnId, column.id)
          : eq(taskTable.status, resolvedStatus),
      ),
    );

  const nextPosition = (maxPositionResult?.maxPosition ?? 0) + 1;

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
          title: title || "",
          status: resolvedStatus,
          columnId: column?.id ?? null,
          startDate: startDate || null,
          dueDate: dueDate || null,
          description: description || "",
          priority: resolvedPriority,
          type: resolvedType,
          parentId: parentId || null,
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

  await publishEvent("task.created", {
    ...createdTask,
    taskId: createdTask.id,
    userId: createdTask.userId ?? "",
    currentUserId: currentUserId,
    type: "created",
    content: null,
  });

  sendToTaskBot("task.created", createdTask).catch((err) => {
    console.error("Lỗi khi gửi thông báo tới task-bot:", err);
  });

  return {
    ...createdTask,
    assigneeName: assignee?.name,
    ...(standaloneWarning ? { warning: standaloneWarning } : {}),
  };
}

export default createTask;
