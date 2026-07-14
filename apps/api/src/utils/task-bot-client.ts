import { eq } from "drizzle-orm";
import db from "../database";
import {
  labelTable,
  projectTable,
  taskFollowerTable,
  userTable,
} from "../database/schema";
import { eventContext } from "../events";

const TASK_BOT_WEBHOOK_URL = process.env.TASK_BOT_URL;

export async function sendToTaskBot(
  eventType: string,
  taskData: {
    id: string;
    title: string;
    userId?: string | null;
    projectId?: string;
    taskUrl?: string;
    webhook_url?: string;
    tasks?: any[];
    sprint_name?: string;
    [key: string]: unknown;
  },
) {
  try {
    let assigneeEmail: string | null = null;
    let assigneeName: string | null = null;

    if (taskData.userId) {
      const [user] = await db
        .select({ email: userTable.email, name: userTable.name })
        .from(userTable)
        .where(eq(userTable.id, taskData.userId))
        .limit(1);

      assigneeEmail = user?.email || null;
      assigneeName = user?.name || null;
    }

    let projectName = "";
    let projectSlug = "";
    if (taskData.projectId) {
      const [proj] = await db
        .select({ name: projectTable.name, slug: projectTable.slug })
        .from(projectTable)
        .where(eq(projectTable.id, taskData.projectId))
        .limit(1);
      projectName = proj?.name || "";
      projectSlug = proj?.slug || "";
    }

    let labelNames: string[] = [];
    try {
      const labels = await db
        .select({ name: labelTable.name })
        .from(labelTable)
        .where(eq(labelTable.taskId, taskData.id));
      labelNames = labels.map((l) => l.name);
    } catch (err) {
      console.error("[Task Bot Client] Lỗi khi lấy nhãn task:", err);
    }

    const store = eventContext.getStore();
    const rawInitiatorId = store?.initiatorId || taskData.currentUserId;
    const initiatorId =
      rawInitiatorId && typeof rawInitiatorId === "string"
        ? rawInitiatorId.split(":")[0]
        : rawInitiatorId;
    let actorEmail: string | null = null;
    let actorName: string | null = null;
    if (initiatorId) {
      const [actor] = await db
        .select({ email: userTable.email, name: userTable.name })
        .from(userTable)
        .where(eq(userTable.id, initiatorId))
        .limit(1);
      actorEmail = actor?.email || null;
      actorName = actor?.name || null;
    }

    let followersEmails: string[] = [];
    try {
      const followers = await db
        .select({ email: userTable.email })
        .from(taskFollowerTable)
        .innerJoin(userTable, eq(taskFollowerTable.userId, userTable.id))
        .where(eq(taskFollowerTable.taskId, taskData.id));
      followersEmails = followers.map((f) => f.email).filter(Boolean);
    } catch (err) {
      console.error("[Task Bot Client] Lỗi khi lấy followers:", err);
    }

    const clientUrl = process.env.KANEO_CLIENT_URL || "http://localhost:5173";
    const taskUrl =
      taskData.taskUrl ||
      (taskData.projectId
        ? `${clientUrl}/dashboard/workspace/ws/project/${taskData.projectId}/task/${taskData.id}`
        : `${clientUrl}/dashboard/tasks/${taskData.id}`);

    const payload = {
      event: eventType,
      timestamp: new Date().toISOString(),
      task_id: taskData.id,
      task_name: taskData.title,
      task_url: taskUrl,
      assigneeEmail: assigneeEmail,
      assigneeName: assigneeName,
      project_name: projectName,
      project_slug: projectSlug,
      task_number: taskData.number || null,
      status: taskData.status || null,
      priority: taskData.priority || null,
      start_date: taskData.startDate
        ? new Date(taskData.startDate).toISOString()
        : null,
      due_date: taskData.dueDate
        ? new Date(taskData.dueDate).toISOString()
        : null,
      description: taskData.description || null,
      type: taskData.type || null,
      labels: labelNames,
      actor_email: actorEmail,
      actor_name: actorName,
      followers_emails: followersEmails,
      comment: taskData.comment || null,
      mentions: taskData.mentions || undefined,
      oldStatus: taskData.oldStatus || null,
      newStatus: taskData.newStatus || null,
      changes: taskData.changes || undefined,
      webhook_url: taskData.webhook_url,
      tasks: taskData.tasks,
      sprint_name: taskData.sprint_name,
      daily_digest_time: taskData.daily_digest_time || null,
    };

    console.log(
      `[Task Bot Client] Đang gọi Webhook task-bot: ${TASK_BOT_WEBHOOK_URL}`,
    );

    if (!TASK_BOT_WEBHOOK_URL) {
      console.error(
        "[Task Bot Client] TASK_BOT_URL không được cấu hình trong .env",
      );
      return;
    }

    const response = await fetch(TASK_BOT_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
      ...(process.env.NODE_ENV !== "production" && {
        rejectUnauthorized: false,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(
        `[Task Bot Client] Gửi thất bại (${response.status}):`,
        errorText,
      );
    } else {
      console.log(
        `[Task Bot Client] Gửi thành công sự kiện '${eventType}' sang task-bot!`,
      );
    }
  } catch (error) {
    console.error(
      "[Task Bot Client] Lỗi kết nối khi gọi sang task-bot:",
      error instanceof Error ? error.message : error,
    );
  }
}
