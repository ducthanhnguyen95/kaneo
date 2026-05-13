import { and, eq, gte, lte } from "drizzle-orm";
import db from "../../database";
import { projectTable, taskTable, timeEntryTable } from "../../database/schema";

type Period = "today" | "this_week" | "this_month" | "this_year" | "custom";

function getDateRange(period: Exclude<Period, "custom">): {
  from: Date;
  to: Date;
} {
  const now = new Date();

  switch (period) {
    case "today": {
      const from = new Date(now);
      from.setHours(0, 0, 0, 0);
      const to = new Date(now);
      to.setHours(23, 59, 59, 999);
      return { from, to };
    }
    case "this_week": {
      const day = now.getDay();
      const diffToMonday = (day + 6) % 7;
      const from = new Date(now);
      from.setDate(now.getDate() - diffToMonday);
      from.setHours(0, 0, 0, 0);
      const to = new Date(from);
      to.setDate(from.getDate() + 6);
      to.setHours(23, 59, 59, 999);
      return { from, to };
    }
    case "this_month": {
      const from = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      const to = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0,
        23,
        59,
        59,
        999,
      );
      return { from, to };
    }
    case "this_year": {
      const from = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      const to = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
      return { from, to };
    }
  }
}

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
  let from: Date;
  let to: Date;

  if (period === "custom" && customFrom && customTo) {
    from = new Date(customFrom);
    from.setHours(0, 0, 0, 0);
    to = new Date(customTo);
    to.setHours(23, 59, 59, 999);
  } else {
    const range = getDateRange(period === "custom" ? "this_week" : period);
    from = range.from;
    to = range.to;
  }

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
