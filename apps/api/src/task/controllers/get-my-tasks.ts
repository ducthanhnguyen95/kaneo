import { and, eq, ne, sql } from "drizzle-orm";
import db from "../../database";
import {
  projectTable,
  taskTable,
  userTable,
  workflowStatusTable,
} from "../../database/schema";
import { visibleProjectCondition } from "../../utils/project-visibility";
import type { TaskType } from "../validate-task-fields";

async function getMyTasks({
  workspaceId,
  userId,
  includeCompleted = false,
}: {
  workspaceId: string;
  userId: string;
  includeCompleted?: boolean;
}) {
  const conditions = [
    eq(taskTable.userId, userId),
    eq(taskTable.isDeleted, false),
    eq(projectTable.workspaceId, workspaceId),
    visibleProjectCondition(userId),
  ];

  if (!includeCompleted) {
    conditions.push(
      ne(
        sql<string>`COALESCE(${workflowStatusTable.category}, ${taskTable.status})`,
        "done",
      ),
    );
  }

  const tasks = await db
    .select({
      id: taskTable.id,
      title: taskTable.title,
      number: taskTable.number,
      description: taskTable.description,
      status:
        sql<string>`COALESCE(${workflowStatusTable.name}, ${taskTable.status})`.as(
          "status",
        ),
      priority: taskTable.priority,
      startDate: taskTable.startDate,
      dueDate: taskTable.dueDate,
      createdAt: taskTable.createdAt,
      type: taskTable.type,
      projectId: taskTable.projectId,
      estimatedTime: taskTable.estimatedTime,
      progress: taskTable.progress,
      projectName: projectTable.name,
      projectSlug: projectTable.slug,
      assigneeName: userTable.name,
      assigneeImage: userTable.image,
    })
    .from(taskTable)
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .leftJoin(userTable, eq(taskTable.userId, userTable.id))
    .leftJoin(
      workflowStatusTable,
      eq(taskTable.statusId, workflowStatusTable.id),
    )
    .where(and(...conditions))
    .orderBy(taskTable.createdAt);

  return tasks.map((task) => ({
    ...task,
    type: task.type as TaskType,
  }));
}

export default getMyTasks;
