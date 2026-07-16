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

function getTimePartsInTz(now: Date, timeZone = "Asia/Ho_Chi_Minh") {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value) - 1;
  const day = Number(parts.find((p) => p.type === "day")?.value);
  const hourPart = Number(parts.find((p) => p.type === "hour")?.value);
  const hour = hourPart % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value);

  const localDateUTC = new Date(Date.UTC(year, month, day, hour, minute));
  const dayOfWeek = localDateUTC.getUTCDay();

  return { year, month, day, hour, minute, dayOfWeek };
}

function isTimeInWindow(
  configTime: string,
  currentHour: number,
  currentMinute: number,
  windowMinutes = 5,
) {
  const [cfgHour, cfgMin] = configTime.split(":").map(Number);
  const configTotal = cfgHour * 60 + cfgMin;
  const currentTotal = currentHour * 60 + currentMinute;

  const diff = currentTotal - configTotal;
  return diff >= 0 && diff < windowMinutes;
}

export async function runDynamicSlackSweeps() {
  console.log("[Scheduler] Running dynamic Slack sweeps check...");
  try {
    const now = new Date();
    const { hour, minute, dayOfWeek } = getTimePartsInTz(now);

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

    if (activeSlackIntegrations.length === 0) {
      return;
    }

    const defaultSetting = {
      dueDateReminderTime: "00:05",
      dueDateReminderDays: 3,
      overdueWarningTime: "06:00",
      overdueWarningDays: 1,
      dailyDigestTime: "09:00",
      dailyDigestDaysOfWeek: [1, 2, 3, 4, 5],
    };

    await Promise.all(
      activeSlackIntegrations.map(async (integration) => {
        try {
          const config = JSON.parse(integration.config);
          const webhookUrl = config.webhookUrl;

          // Fetch project and its reminder settings
          const project = await db.query.projectTable.findFirst({
            where: eq(projectTable.id, integration.projectId),
            with: {
              slackReminderSetting: true,
            },
          });

          if (!project || project.archivedAt) return;

          const setting = project.slackReminderSetting || defaultSetting;

          // 1. Due date reminder check
          if (isTimeInWindow(setting.dueDateReminderTime, hour, minute)) {
            console.log(
              `[Scheduler] Project ${project.name} matching due date reminder setting at ${setting.dueDateReminderTime}. Days: ${setting.dueDateReminderDays}`,
            );
            const start = getDayBoundsInTz(now, 1).start;
            const end = getDayBoundsInTz(now, setting.dueDateReminderDays).end;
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
                  eq(taskTable.projectId, project.id),
                  isNotNull(taskTable.userId),
                  isNotNull(taskTable.dueDate),
                  between(taskTable.dueDate, start, end),
                  or(
                    isNull(columnTable.isFinal),
                    eq(columnTable.isFinal, false),
                  ),
                  eq(taskTable.isDeleted, false),
                ),
              );

            await Promise.all(
              tasks.map((task) =>
                sendToTaskBot("task.due_date_reminder", task).catch((err) =>
                  console.error(
                    `[Scheduler] Failed to send due date reminder for task ${task.id}:`,
                    err,
                  ),
                ),
              ),
            );
          }

          // 2. Overdue warning check
          if (isTimeInWindow(setting.overdueWarningTime, hour, minute)) {
            console.log(
              `[Scheduler] Project ${project.name} matching overdue warning setting at ${setting.overdueWarningTime}. Days: ${setting.overdueWarningDays}`,
            );
            const { start, end } = getDayBoundsInTz(
              now,
              -setting.overdueWarningDays,
            );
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
                  eq(taskTable.projectId, project.id),
                  isNotNull(taskTable.dueDate),
                  between(taskTable.dueDate, start, end),
                  or(
                    isNull(columnTable.isFinal),
                    eq(columnTable.isFinal, false),
                  ),
                  eq(taskTable.isDeleted, false),
                ),
              );

            await Promise.all(
              tasks.map((task) =>
                sendToTaskBot("task.overdue_warning", task).catch((err) =>
                  console.error(
                    `[Scheduler] Failed to send overdue warning for task ${task.id}:`,
                    err,
                  ),
                ),
              ),
            );
          }

          // 3. Daily digest check
          const days =
            (setting.dailyDigestDaysOfWeek as number[]) ||
            defaultSetting.dailyDigestDaysOfWeek;
          const matchesDay =
            days.includes(dayOfWeek) ||
            (dayOfWeek === 0 && days.includes(7)) ||
            (dayOfWeek === 7 && days.includes(0));
          if (
            matchesDay &&
            isTimeInWindow(setting.dailyDigestTime, hour, minute)
          ) {
            if (
              !webhookUrl ||
              !webhookUrl.trim() ||
              !webhookUrl.startsWith("http")
            ) {
              console.log(
                `[Scheduler] Skipping daily digest for project ${project.name} because webhookUrl is not configured or invalid.`,
              );
              return;
            }
            console.log(
              `[Scheduler] Project ${project.name} matching daily digest setting at ${setting.dailyDigestTime}.`,
            );
            const activeSprint = await db.query.sprintTable.findFirst({
              where: and(
                eq(sprintTable.projectId, project.id),
                eq(sprintTable.status, "active"),
              ),
            });

            if (activeSprint) {
              const columns = await db
                .select({
                  slug: columnTable.slug,
                  position: columnTable.position,
                })
                .from(columnTable)
                .where(eq(columnTable.projectId, project.id))
                .orderBy(asc(columnTable.position));

              const columnSlugs = columns.map((col) => col.slug);
              const _columnOrderMap = new Map(
                columnSlugs.map((slug, idx) => [slug, idx]),
              );

              if (columnSlugs.length > 0) {
                const tasks = await db
                  .select({
                    id: taskTable.id,
                    title: taskTable.title,
                    number: taskTable.number,
                    status: taskTable.status,
                    priority: taskTable.priority,
                    updatedAt: taskTable.updatedAt,
                    type: taskTable.type,
                    dueDate: taskTable.dueDate,
                    assigneeName: userTable.name,
                  })
                  .from(taskTable)
                  .leftJoin(userTable, eq(taskTable.userId, userTable.id))
                  .where(
                    and(
                      eq(taskTable.projectId, project.id),
                      eq(taskTable.isDeleted, false),
                      eq(taskTable.sprintId, activeSprint.id),
                      inArray(taskTable.status, columnSlugs),
                      inArray(taskTable.type, [
                        "story",
                        "task",
                        "bug",
                        "change_request",
                        "uat_bug",
                        "other",
                      ]),
                    ),
                  );

                const priorityWeight: Record<string, number> = {
                  urgent: 4,
                  high: 3,
                  medium: 2,
                  low: 1,
                  "no-priority": 0,
                };

                tasks.sort((a, b) => {
                  const pA =
                    priorityWeight[a.priority?.toLowerCase() ?? "low"] ?? 1;
                  const pB =
                    priorityWeight[b.priority?.toLowerCase() ?? "low"] ?? 1;
                  if (pB !== pA) {
                    return pB - pA;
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
                  type: t.type,
                  dueDate: t.dueDate ? t.dueDate.toISOString() : null,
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
                  daily_digest_time: setting.dailyDigestTime,
                };

                await sendToTaskBot("daily_digest", digestPayload);
              }
            }
          }
        } catch (err) {
          console.error(
            `[Scheduler] Error generating dynamic sweeps for project ${integration.projectId}:`,
            err,
          );
        }
      }),
    );
  } catch (err) {
    console.error("[Scheduler] Error in dynamic Slack sweeps check:", err);
  }
}
