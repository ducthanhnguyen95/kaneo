import { and, eq, gte, lte } from "drizzle-orm";
import db from "../../database";
import {
  projectTable,
  taskTable,
  timeEntryTable,
  userTable,
} from "../../database/schema";
import { visibleProjectCondition } from "../../utils/project-visibility";
import { type Period, resolveDateRange } from "./_date-range";

/**
 * Workspace-wide timesheet: returns a flat list of every member's time entries
 * within the selected period. Grouping (project -> day -> employee) and the
 * BR-04 display cap are applied on the frontend so totals stay accurate.
 */
async function getWorkspaceTimesheet({
  workspaceId,
  viewerId,
  period = "this_week",
  from: customFrom,
  to: customTo,
}: {
  workspaceId: string;
  viewerId: string;
  period?: Period;
  from?: string;
  to?: string;
}) {
  const { from, to } = resolveDateRange({
    period,
    from: customFrom,
    to: customTo,
  });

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
      userId: timeEntryTable.userId,
      userName: userTable.name,
      userEmail: userTable.email,
    })
    .from(timeEntryTable)
    .innerJoin(taskTable, eq(timeEntryTable.taskId, taskTable.id))
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .leftJoin(userTable, eq(timeEntryTable.userId, userTable.id))
    .where(
      and(
        eq(projectTable.workspaceId, workspaceId),
        visibleProjectCondition(viewerId),
        gte(timeEntryTable.startTime, from),
        lte(timeEntryTable.startTime, to),
      ),
    )
    .orderBy(timeEntryTable.startTime);

  const totalMinutes = entries.reduce((sum, e) => sum + (e.duration ?? 0), 0);

  return {
    entries,
    stats: {
      totalMinutes,
      entriesCount: entries.length,
      projectsCount: new Set(entries.map((e) => e.projectId)).size,
      membersCount: new Set(entries.map((e) => e.userId).filter(Boolean)).size,
    },
    period: {
      from: from.toISOString(),
      to: to.toISOString(),
    },
  };
}

export default getWorkspaceTimesheet;
