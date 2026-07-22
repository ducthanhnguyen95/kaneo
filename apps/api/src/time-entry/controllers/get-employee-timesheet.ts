import { and, eq } from "drizzle-orm";
import db from "../../database";
import {
  projectTable,
  taskTable,
  timeEntryTable,
  userTable,
} from "../../database/schema";
import { visibleProjectCondition } from "../../utils/project-visibility";

/**
 * Employee detail timesheet (BR-05): returns the full history of a single
 * member across every project in the workspace, with no display cap applied.
 */
async function getEmployeeTimesheet({
  workspaceId,
  userId,
  viewerId,
}: {
  workspaceId: string;
  userId: string;
  viewerId: string;
}) {
  const [user] = await db
    .select({ id: userTable.id, name: userTable.name, email: userTable.email })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .limit(1);

  const entries = await db
    .select({
      id: timeEntryTable.id,
      duration: timeEntryTable.duration,
      startTime: timeEntryTable.startTime,
      description: timeEntryTable.description,
      taskId: timeEntryTable.taskId,
      taskTitle: taskTable.title,
      taskNumber: taskTable.number,
      projectId: taskTable.projectId,
      projectName: projectTable.name,
      projectSlug: projectTable.slug,
    })
    .from(timeEntryTable)
    .innerJoin(taskTable, eq(timeEntryTable.taskId, taskTable.id))
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(
      and(
        eq(timeEntryTable.userId, userId),
        eq(projectTable.workspaceId, workspaceId),
        visibleProjectCondition(viewerId),
      ),
    )
    .orderBy(timeEntryTable.startTime);

  const totalMinutes = entries.reduce((sum, e) => sum + (e.duration ?? 0), 0);
  const uniqueDays = new Set(
    entries.map((e) => e.startTime.toISOString().split("T")[0]),
  ).size;
  const avgPerDayMinutes =
    uniqueDays > 0 ? Math.round(totalMinutes / uniqueDays) : 0;

  return {
    user: user ?? null,
    entries: entries.reverse(),
    stats: {
      totalMinutes,
      entriesCount: entries.length,
      daysWorked: uniqueDays,
      avgPerDayMinutes,
    },
  };
}

export default getEmployeeTimesheet;
