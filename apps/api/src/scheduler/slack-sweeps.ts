import {
  and,
  asc,
  between,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
} from "drizzle-orm";
import db from "../database";
import {
  columnTable,
  integrationTable,
  projectTable,
  sprintTable,
  taskTable,
  userTable,
} from "../database/schema";
import { sendToTaskBot } from "../utils/task-bot-client";

function getDayBoundsInTz(
  now: Date,
  offsetDays: number,
  timeZone = "Asia/Ho_Chi_Minh",
  tzOffsetHours = 7,
) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const parts = formatter.formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value) - 1;
  const day = Number(parts.find((p) => p.type === "day")?.value);

  const baseDateUTC = new Date(Date.UTC(year, month, day));
  const targetDateUTC = new Date(
    baseDateUTC.getTime() + offsetDays * 24 * 60 * 60 * 1000,
  );
  const start = new Date(
    targetDateUTC.getTime() - tzOffsetHours * 60 * 60 * 1000,
  );
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);

  return { start, end };
}

export async function runDueDateReminderSweep() {
  console.log("[Scheduler] Running due date reminder sweep...");
  try {
    const now = new Date();
    const { start, end } = getDayBoundsInTz(now, 3);

    const tasks = await db
      .select({
        id: taskTable.id,
        title: taskTable.title,
        userId: taskTable.userId,
        dueDate: taskTable.dueDate,
        projectId: taskTable.projectId,
        number: taskTable.number,
        status: taskTable.status,
        priority: taskTable.priority,
        description: taskTable.description,
        type: taskTable.type,
      })
      .from(taskTable)
      .leftJoin(columnTable, eq(taskTable.columnId, columnTable.id))
      .where(
        and(
          isNotNull(taskTable.userId),
          isNotNull(taskTable.dueDate),
          between(taskTable.dueDate, start, end),
          or(isNull(columnTable.isFinal), eq(columnTable.isFinal, false)),
          eq(taskTable.isDeleted, false),
        ),
      );

    console.log(`[Scheduler] Found ${tasks.length} tasks due in 3 days.`);
    for (const task of tasks) {
      await sendToTaskBot("task.due_date_reminder", task);
    }
  } catch (err) {
    console.error("[Scheduler] Error in due date reminder sweep:", err);
  }
}

export async function runOverdueWarningSweep() {
  console.log("[Scheduler] Running overdue warning sweep...");
  try {
    const now = new Date();
    const { start, end } = getDayBoundsInTz(now, -1);

    const tasks = await db
      .select({
        id: taskTable.id,
        title: taskTable.title,
        userId: taskTable.userId,
        dueDate: taskTable.dueDate,
        projectId: taskTable.projectId,
        number: taskTable.number,
        status: taskTable.status,
        priority: taskTable.priority,
        description: taskTable.description,
        type: taskTable.type,
      })
      .from(taskTable)
      .leftJoin(columnTable, eq(taskTable.columnId, columnTable.id))
      .where(
        and(
          isNotNull(taskTable.dueDate),
          between(taskTable.dueDate, start, end),
          or(isNull(columnTable.isFinal), eq(columnTable.isFinal, false)),
          eq(taskTable.isDeleted, false),
        ),
      );

    console.log(`[Scheduler] Found ${tasks.length} overdue tasks.`);
    for (const task of tasks) {
      await sendToTaskBot("task.overdue_warning", task);
    }
  } catch (err) {
    console.error("[Scheduler] Error in overdue warning sweep:", err);
  }
}

export async function runDailyDigestSweep() {
  console.log("[Scheduler] Running daily digest sweep...");
  try {
    const activeSlackIntegrations = await db
      .select({
        id: integrationTable.id,
        projectId: integrationTable.projectId,
        config: integrationTable.config,
      })
      .from(integrationTable)
      .where(
        and(
          eq(integrationTable.type, "slack"),
          eq(integrationTable.isActive, true),
        ),
      );

    console.log(
      `[Scheduler] Found ${activeSlackIntegrations.length} active Slack integrations.`,
    );

    for (const integration of activeSlackIntegrations) {
      try {
        const config = JSON.parse(integration.config);
        const webhookUrl = config.webhookUrl;
        if (!webhookUrl) {
          console.warn(
            `[Scheduler] Integration ${integration.id} has no webhookUrl config.`,
          );
          continue;
        }

        const activeSprint = await db.query.sprintTable.findFirst({
          where: and(
            eq(sprintTable.projectId, integration.projectId),
            eq(sprintTable.status, "active"),
          ),
        });

        if (!activeSprint) {
          console.log(
            `[Scheduler] Project ${integration.projectId} has no active sprint. Skipping digest.`,
          );
          continue;
        }

        const project = await db.query.projectTable.findFirst({
          where: eq(projectTable.id, integration.projectId),
        });

        if (!project) continue;

        const columns = await db
          .select({ slug: columnTable.slug, position: columnTable.position })
          .from(columnTable)
          .where(eq(columnTable.projectId, project.id))
          .orderBy(asc(columnTable.position));

        const columnSlugs = columns.map((col) => col.slug);
        const columnOrderMap = new Map(
          columnSlugs.map((slug, idx) => [slug, idx]),
        );

        if (columnSlugs.length === 0) {
          console.log(
            `[Scheduler] Project ${project.name} has no columns. Skipping digest.`,
          );
          continue;
        }

        const tasks = await db
          .select({
            id: taskTable.id,
            title: taskTable.title,
            number: taskTable.number,
            status: taskTable.status,
            priority: taskTable.priority,
            updatedAt: taskTable.updatedAt,
            assigneeName: userTable.name,
          })
          .from(taskTable)
          .leftJoin(userTable, eq(taskTable.userId, userTable.id))
          .where(
            and(
              eq(taskTable.projectId, project.id),
              eq(taskTable.isDeleted, false),
              inArray(taskTable.status, columnSlugs),
            ),
          );

        tasks.sort((a, b) => {
          const orderA = columnOrderMap.get(a.status) ?? 999;
          const orderB = columnOrderMap.get(b.status) ?? 999;
          if (orderA !== orderB) {
            return orderA - orderB;
          }
          return b.updatedAt.getTime() - a.updatedAt.getTime();
        });

        const clientUrl =
          process.env.KANEO_CLIENT_URL || "http://localhost:5173";
        const taskList = tasks.map((t) => ({
          id: t.id,
          title: t.title,
          number: t.number,
          status: t.status,
          priority: t.priority,
          assigneeName: t.assigneeName || "Unassigned",
          updatedAt: t.updatedAt.toISOString(),
          task_url: `${clientUrl}/dashboard/workspace/ws/project/${project.id}/task/${t.id}`,
        }));

        const digestPayload = {
          id: project.id,
          title: project.name,
          projectId: project.id,
          event: "daily_digest",
          project_name: project.name,
          project_slug: project.slug,
          sprint_name: activeSprint.name,
          webhook_url: webhookUrl,
          tasks: taskList,
        };

        await sendToTaskBot("daily_digest", digestPayload);
      } catch (err) {
        console.error(
          `[Scheduler] Error generating daily digest for project ${integration.projectId}:`,
          err,
        );
      }
    }
  } catch (err) {
    console.error("[Scheduler] Error in daily digest sweep:", err);
  }
}
