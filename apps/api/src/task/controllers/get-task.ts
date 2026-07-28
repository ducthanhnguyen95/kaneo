import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  projectTable,
  sprintTable,
  taskFollowerTable,
  taskTable,
  userTable,
  workflowStatusTable,
} from "../../database/schema";
import type { TaskType } from "../validate-task-fields";

async function buildAncestorPath(
  parentId: string | null,
): Promise<
  Array<{ id: string; title: string; type: TaskType; number: number | null }>
> {
  if (!parentId) return [];

  const ancestors: Array<{
    id: string;
    title: string;
    type: TaskType;
    number: number | null;
  }> = [];
  let currentId: string | null = parentId;

  while (currentId) {
    const [row] = await db
      .select({
        id: taskTable.id,
        title: taskTable.title,
        type: taskTable.type,
        number: taskTable.number,
        parentId: taskTable.parentId,
      })
      .from(taskTable)
      .where(and(eq(taskTable.id, currentId), eq(taskTable.isDeleted, false)))
      .limit(1);

    if (!row) break;

    ancestors.unshift({
      id: row.id,
      title: row.title,
      type: row.type as TaskType,
      number: row.number,
    });
    currentId = row.parentId;
  }

  return ancestors;
}

async function getTask(taskId: string) {
  const task = await db
    .select({
      id: taskTable.id,
      title: taskTable.title,
      number: taskTable.number,
      description: taskTable.description,
      status:
        sql<string>`COALESCE(${workflowStatusTable.name}, ${taskTable.status})`.as(
          "status",
        ),
      statusId: taskTable.statusId,
      priority: taskTable.priority,
      startDate: taskTable.startDate,
      dueDate: taskTable.dueDate,
      position: taskTable.position,
      createdAt: taskTable.createdAt,
      userId: taskTable.userId,
      assigneeName: userTable.name,
      assigneeId: userTable.id,
      projectId: taskTable.projectId,
      projectSlug: projectTable.slug,
      projectName: projectTable.name,
      type: taskTable.type,
      parentId: taskTable.parentId,
      estimatedTime: taskTable.estimatedTime,
      progress: taskTable.progress,
      reporterId: taskTable.reporterId,
      sprintId: taskTable.sprintId,
      sprintName: sprintTable.name,
    })
    .from(taskTable)
    .leftJoin(userTable, eq(taskTable.userId, userTable.id))
    .leftJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .leftJoin(sprintTable, eq(taskTable.sprintId, sprintTable.id))
    .leftJoin(
      workflowStatusTable,
      eq(taskTable.statusId, workflowStatusTable.id),
    )
    .where(and(eq(taskTable.id, taskId), eq(taskTable.isDeleted, false)))
    .limit(1);

  if (!task.length || !task[0]) {
    throw new HTTPException(404, {
      message: "Task not found",
    });
  }

  const taskRow = task[0];
  const ancestorPath = await buildAncestorPath(taskRow.parentId);

  const parent =
    ancestorPath.length > 0 ? ancestorPath[ancestorPath.length - 1] : null;

  let reporter = null;
  if (taskRow.reporterId) {
    const [user] = await db
      .select({
        id: userTable.id,
        name: userTable.name,
        email: userTable.email,
        image: userTable.image,
      })
      .from(userTable)
      .where(eq(userTable.id, taskRow.reporterId))
      .limit(1);
    if (user) {
      reporter = user;
    }
  }

  const followers = await db
    .select({
      id: userTable.id,
      name: userTable.name,
      email: userTable.email,
      image: userTable.image,
    })
    .from(taskFollowerTable)
    .innerJoin(userTable, eq(taskFollowerTable.userId, userTable.id))
    .where(eq(taskFollowerTable.taskId, taskId));

  return {
    ...taskRow,
    type: taskRow.type as TaskType,
    parent,
    ancestorPath,
    reporter,
    followers,
  };
}

export default getTask;
