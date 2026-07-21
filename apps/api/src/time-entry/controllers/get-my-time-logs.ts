import { and, eq, gte, lte } from "drizzle-orm";
import db from "../../database";
import { projectTable, taskTable, timeEntryTable } from "../../database/schema";
import { visibleProjectCondition } from "../../utils/project-visibility";
import { type Period, resolveDateRange } from "./_date-range";

async function getMyTimeLogs({
  workspaceId,
  userId,
  period = "this_week",
  from: customFrom,
  to: customTo,
}: {
  workspaceId: string;
  userId: string;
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
    })
    .from(timeEntryTable)
    .innerJoin(taskTable, eq(timeEntryTable.taskId, taskTable.id))
    .innerJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .where(
      and(
        eq(timeEntryTable.userId, userId),
        eq(projectTable.workspaceId, workspaceId),
        visibleProjectCondition(userId),
        gte(timeEntryTable.startTime, from),
        lte(timeEntryTable.startTime, to),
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
    entries: entries.reverse(),
    stats: {
      totalMinutes,
      entriesCount: entries.length,
      daysWorked: uniqueDays,
      avgPerDayMinutes,
    },
    period: {
      from: from.toISOString(),
      to: to.toISOString(),
    },
  };
}

export default getMyTimeLogs;
