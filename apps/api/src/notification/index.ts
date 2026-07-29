import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import { assetTable, taskTable, userTable } from "../database/schema";
import { subscribeToEvent } from "../events";
import { notificationSchema } from "../schemas";
import { sendToTaskBot } from "../utils/task-bot-client";
import clearNotifications from "./controllers/clear-notifications";
import createNotification from "./controllers/create-notification";
import getNotifications from "./controllers/get-notifications";
import markAllNotificationsAsRead from "./controllers/mark-all-notifications-as-read";
import markAsRead from "./controllers/mark-notification-as-read";

const bulkResultSchema = v.object({
  success: v.boolean(),
  count: v.optional(v.number()),
});

const notification = new Hono<{
  Variables: {
    userId: string;
  };
}>()
  .get(
    "/",
    describeRoute({
      operationId: "listNotifications",
      tags: ["Notifications"],
      description: "Get all notifications for the current user",
      responses: {
        200: {
          description: "List of notifications",
          content: {
            "application/json": {
              schema: resolver(v.array(notificationSchema)),
            },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      const notifications = await getNotifications(userId);
      return c.json(notifications);
    },
  )
  .post(
    "/",
    describeRoute({
      operationId: "createNotification",
      tags: ["Notifications"],
      description: "Create a new notification for a user",
      responses: {
        200: {
          description: "Notification created successfully",
          content: {
            "application/json": { schema: resolver(notificationSchema) },
          },
        },
      },
    }),
    validator(
      "json",
      v.object({
        title: v.optional(v.nullable(v.string())),
        message: v.optional(v.nullable(v.string())),
        type: v.string(),
        eventData: v.optional(v.nullable(v.record(v.string(), v.unknown()))),
        relatedEntityId: v.optional(v.string()),
        relatedEntityType: v.optional(v.string()),
      }),
    ),
    async (c) => {
      const {
        title,
        message,
        type,
        eventData,
        relatedEntityId,
        relatedEntityType,
      } = c.req.valid("json");
      const userId = c.get("userId");
      const notification = await createNotification({
        userId,
        title,
        content: message,
        type,
        eventData,
        resourceId: relatedEntityId,
        resourceType: relatedEntityType,
      });
      return c.json(notification);
    },
  )
  .patch(
    "/:id/read",
    describeRoute({
      operationId: "markNotificationAsRead",
      tags: ["Notifications"],
      description: "Mark a specific notification as read",
      responses: {
        200: {
          description: "Notification marked as read",
          content: {
            "application/json": { schema: resolver(notificationSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    async (c) => {
      const { id } = c.req.valid("param");
      const userId = c.get("userId");
      const notification = await markAsRead(id, userId);
      return c.json(notification);
    },
  )
  .patch(
    "/read-all",
    describeRoute({
      operationId: "markAllNotificationsAsRead",
      tags: ["Notifications"],
      description: "Mark all notifications as read for the current user",
      responses: {
        200: {
          description: "All notifications marked as read",
          content: {
            "application/json": { schema: resolver(bulkResultSchema) },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      const result = await markAllNotificationsAsRead(userId);
      return c.json(result);
    },
  )
  .delete(
    "/clear-all",
    describeRoute({
      operationId: "clearAllNotifications",
      tags: ["Notifications"],
      description: "Clear all notifications for the current user",
      responses: {
        200: {
          description: "All notifications cleared",
          content: {
            "application/json": { schema: resolver(bulkResultSchema) },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      const result = await clearNotifications(userId);
      return c.json(result);
    },
  );

subscribeToEvent<{
  taskId: string;
  userId: string;
  title: string;
  projectId: string;
}>("task.created", async (data) => {
  if (data.userId) {
    await createNotification({
      userId: data.userId,
      type: "task_created",
      eventData: {
        taskTitle: data.title,
      },
      resourceId: data.taskId,
      resourceType: "task",
    });
  }
});

subscribeToEvent<{
  workspaceId: string;
  workspaceName: string;
  ownerEmail: string;
  ownerId?: string;
}>("workspace.created", async (data) => {
  if (data.ownerId) {
    await createNotification({
      userId: data.ownerId,
      type: "workspace_created",
      eventData: {
        workspaceName: data.workspaceName,
      },
      resourceId: data.workspaceId,
      resourceType: "workspace",
    });
  }
});

subscribeToEvent<{
  taskId: string;
  userId: string;
  oldStatus: string;
  newStatus: string;
  title: string;
  assigneeId?: string;
  projectId: string;
}>("task.status_changed", async (data) => {
  if (data.assigneeId && data.assigneeId !== data.userId) {
    await createNotification({
      userId: data.assigneeId,
      type: "task_status_changed",
      eventData: {
        taskTitle: data.title,
        oldStatus: data.oldStatus,
        newStatus: data.newStatus,
      },
      resourceId: data.taskId,
      resourceType: "task",
    });
  }

  try {
    const bufferKey = `${data.taskId}_${data.userId}`;
    const existingBuffer = taskUpdateBuffers.get(bufferKey);
    if (existingBuffer) {
      if (existingBuffer.statusChange) {
        existingBuffer.statusChange.newStatus = data.newStatus;
      } else {
        existingBuffer.statusChange = {
          oldStatus: data.oldStatus,
          newStatus: data.newStatus,
        };
      }

      if (
        (existingBuffer.statusChange.oldStatus || "").trim() ===
        (existingBuffer.statusChange.newStatus || "").trim()
      ) {
        delete existingBuffer.statusChange;
      }
    } else {
      taskUpdateBuffers.set(bufferKey, {
        projectId: data.projectId,
        userId: data.userId,
        changes: {},
        statusChange: {
          oldStatus: data.oldStatus,
          newStatus: data.newStatus,
        },
      });
    }
    setAutoFlushTimeout(data.taskId, data.userId);
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.status_changed:", err);
  }
});

subscribeToEvent<{
  taskId: string;
  userId: string;
  oldAssignee: string | null;
  newAssignee: string;
  newAssigneeId: string;
  title: string;
}>("task.assignee_changed", async (data) => {
  if (data.newAssigneeId) {
    await createNotification({
      userId: data.newAssigneeId,
      type: "task_assignee_changed",
      eventData: {
        taskTitle: data.title,
      },
      resourceId: data.taskId,
      resourceType: "task",
    });
  }

  try {
    const [task] = await db
      .select({ projectId: taskTable.projectId })
      .from(taskTable)
      .where(eq(taskTable.id, data.taskId))
      .limit(1);

    if (task) {
      const bufferKey = `${data.taskId}_${data.userId}`;
      const existingBuffer = taskUpdateBuffers.get(bufferKey);
      const oldId = data.oldAssignee || null;
      const newId = data.newAssigneeId || null;

      if (existingBuffer) {
        if (existingBuffer.assigneeChange) {
          existingBuffer.assigneeChange.newAssigneeId = newId;
        } else {
          existingBuffer.assigneeChange = {
            oldAssigneeId: oldId,
            newAssigneeId: newId,
          };
        }

        if (
          existingBuffer.assigneeChange.oldAssigneeId ===
          existingBuffer.assigneeChange.newAssigneeId
        ) {
          delete existingBuffer.assigneeChange;
        }
      } else {
        taskUpdateBuffers.set(bufferKey, {
          projectId: task.projectId,
          userId: data.userId,
          changes: {},
          assigneeChange: {
            oldAssigneeId: oldId,
            newAssigneeId: newId,
          },
        });
      }
      setAutoFlushTimeout(data.taskId, data.userId);
    }
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.assignee_changed:", err);
  }
});

subscribeToEvent<{
  timeEntryId: string;
  taskId: string;
  userId: string;
  taskOwnerId?: string;
  taskTitle?: string;
}>("time-entry.created", async (data) => {
  if (data.taskOwnerId && data.taskOwnerId !== data.userId) {
    await createNotification({
      userId: data.taskOwnerId,
      type: "time_entry_created",
      eventData: {
        taskTitle: data.taskTitle ?? null,
      },
      resourceId: data.taskId,
      resourceType: "task",
    });
  }
});

subscribeToEvent<{
  id: string;
  taskId: string;
  userId: string;
  content: string;
  comment: string;
  projectId: string;
}>("task.comment_created", async (data) => {
  try {
    const matches = [...data.content.matchAll(/<mention id="([^"]+)">/g)];
    const mentionUserIds = [...new Set(matches.map((m) => m[1]))];

    let mentions: Array<{ email: string; name: string }> = [];
    if (mentionUserIds.length > 0) {
      const users = await db
        .select({ email: userTable.email, name: userTable.name })
        .from(userTable)
        .where(inArray(userTable.id, mentionUserIds));
      mentions = users;
    }

    const [task] = await db
      .select()
      .from(taskTable)
      .where(eq(taskTable.id, data.taskId))
      .limit(1);

    if (task) {
      await sendToTaskBot("task.comment_created", {
        ...task,
        comment: data.content,
        mentions,
        currentUserId: data.userId,
      });
    }
  } catch (err) {
    console.error("Lỗi khi gửi webhook task.comment_created:", err);
  }
});

export interface TaskUpdateBuffer {
  projectId: string;
  userId: string;
  changes: Record<string, { oldValue: string; newValue: string }>;
  statusChange?: { oldStatus: string; newStatus: string };
  assigneeChange?: {
    oldAssigneeId: string | null;
    newAssigneeId: string | null;
  };
}

const taskUpdateTimeouts = new Map<string, NodeJS.Timeout>();

class TaskUpdateBufferMap extends Map<string, TaskUpdateBuffer> {
  clear() {
    super.clear();
    for (const timeout of taskUpdateTimeouts.values()) {
      clearTimeout(timeout);
    }
    taskUpdateTimeouts.clear();
  }

  delete(key: string) {
    const timeout = taskUpdateTimeouts.get(key);
    if (timeout) {
      clearTimeout(timeout);
      taskUpdateTimeouts.delete(key);
    }
    return super.delete(key);
  }
}

export const taskUpdateBuffers = new TaskUpdateBufferMap();

export async function flushTaskUpdateBuffer(
  taskId: string,
  userId?: string,
): Promise<boolean> {
  if (userId) {
    const key = `${taskId}_${userId}`;
    return await flushBufferByKey(key, taskId);
  }
  // Flush all buffers matching the taskId prefix
  let sent = false;
  const prefix = `${taskId}_`;
  for (const key of taskUpdateBuffers.keys()) {
    if (key.startsWith(prefix) || key === taskId) {
      const result = await flushBufferByKey(key, taskId);
      if (result) sent = true;
    }
  }
  return sent;
}

async function flushBufferByKey(key: string, taskId: string): Promise<boolean> {
  const buffer = taskUpdateBuffers.get(key);
  if (!buffer) return false;

  taskUpdateBuffers.delete(key);

  let sent = false;

  try {
    const [task] = await db
      .select()
      .from(taskTable)
      .where(eq(taskTable.id, taskId))
      .limit(1);

    if (task) {
      if (buffer.assigneeChange) {
        await sendToTaskBot("task.assignee_changed", {
          ...task,
          userId: buffer.assigneeChange.newAssigneeId,
          currentUserId: buffer.userId,
        });
        sent = true;
      }

      if (buffer.statusChange) {
        await sendToTaskBot("task.status_changed", {
          ...task,
          oldStatus: buffer.statusChange.oldStatus,
          newStatus: buffer.statusChange.newStatus,
          currentUserId: buffer.userId,
        });
        sent = true;
      }

      if (Object.keys(buffer.changes).length > 0) {
        await sendToTaskBot("task.updated", {
          ...task,
          changes: buffer.changes,
          currentUserId: buffer.userId,
        });
        sent = true;
      }
    }
  } catch (err) {
    console.error(
      `Lỗi khi gửi thông báo cập nhật tổng hợp cho task ${taskId}:`,
      err,
    );
  }

  return sent;
}

function setAutoFlushTimeout(taskId: string, userId: string) {
  const key = `${taskId}_${userId}`;
  const existingTimeout = taskUpdateTimeouts.get(key);
  if (existingTimeout) {
    clearTimeout(existingTimeout);
  }

  const timeout = setTimeout(async () => {
    taskUpdateTimeouts.delete(key);
    await flushTaskUpdateBuffer(taskId, userId);
  }, 5000);

  taskUpdateTimeouts.set(key, timeout);
}

function updateOrCreateBuffer(
  taskId: string,
  projectId: string,
  userId: string,
  key: string,
  oldValue: string,
  newValue: string,
) {
  const oldValTrimmed = (oldValue || "").trim();
  const newValTrimmed = (newValue || "").trim();

  const bufferKey = `${taskId}_${userId}`;
  const existingBuffer = taskUpdateBuffers.get(bufferKey);
  if (existingBuffer) {
    if (existingBuffer.changes[key]) {
      existingBuffer.changes[key].newValue = newValue;
    } else {
      existingBuffer.changes[key] = {
        oldValue: oldValue,
        newValue: newValue,
      };
    }

    const currentOldValTrimmed = (
      existingBuffer.changes[key].oldValue || ""
    ).trim();
    const currentNewValTrimmed = (
      existingBuffer.changes[key].newValue || ""
    ).trim();

    if (currentOldValTrimmed === currentNewValTrimmed) {
      delete existingBuffer.changes[key];
    }

    if (
      Object.keys(existingBuffer.changes).length === 0 &&
      !existingBuffer.statusChange &&
      !existingBuffer.assigneeChange
    ) {
      taskUpdateBuffers.delete(bufferKey);
    }
  } else {
    if (oldValTrimmed !== newValTrimmed) {
      taskUpdateBuffers.set(bufferKey, {
        projectId,
        userId,
        changes: {
          [key]: {
            oldValue,
            newValue,
          },
        },
      });
    }
  }

  if (taskUpdateBuffers.has(bufferKey)) {
    setAutoFlushTimeout(taskId, userId);
  }
}

subscribeToEvent<{
  taskId: string;
  projectId: string;
  title: string;
  status: string;
  userId: string;
  changes?: Record<string, { oldValue: string; newValue: string }>;
}>("task.updated", async (data) => {
  try {
    if (!data.changes || Object.keys(data.changes).length === 0) {
      return;
    }

    for (const [key, val] of Object.entries(data.changes)) {
      updateOrCreateBuffer(
        data.taskId,
        data.projectId,
        data.userId,
        key,
        val.oldValue,
        val.newValue,
      );
    }
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.updated:", err);
  }
});

subscribeToEvent<{
  taskId: string;
  projectId: string;
  userId: string;
  oldTitle: string;
  newTitle: string;
}>("task.title_changed", async (data) => {
  try {
    updateOrCreateBuffer(
      data.taskId,
      data.projectId,
      data.userId,
      "title",
      data.oldTitle,
      data.newTitle,
    );
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.title_changed:", err);
  }
});

subscribeToEvent<{
  taskId: string;
  projectId: string;
  userId: string;
  oldDescription: string;
  newDescription: string;
}>("task.description_changed", async (data) => {
  try {
    const oldDescription = data.oldDescription || "";
    const newDescription = data.newDescription || "";

    const imageRegex =
      /!\[([^\]]*)\]\((?:https?:\/\/[^/]+)?\/api\/asset\/([a-zA-Z0-9_-]+)\)/g;
    const attachmentRegex =
      /<kaneo-attachment\s+[^>]*url="(?:https?:\/\/[^/]+)?\/api\/asset\/([a-zA-Z0-9_-]+)"[^>]*>/g;

    const oldAssetIds = [
      ...oldDescription.matchAll(/\/api\/asset\/([a-zA-Z0-9_-]+)/g),
    ].map((m) => m[1]);
    const newAssetIds = [
      ...newDescription.matchAll(/\/api\/asset\/([a-zA-Z0-9_-]+)/g),
    ].map((m) => m[1]);

    const oldUniqueIds = [...new Set(oldAssetIds)];
    const newUniqueIds = [...new Set(newAssetIds)];

    const hasAttachmentsChanged =
      oldUniqueIds.length !== newUniqueIds.length ||
      oldUniqueIds.some((id, index) => id !== newUniqueIds[index]);

    // Clean description of any image/attachment references
    const cleanOldDesc = oldDescription
      .replace(imageRegex, "")
      .replace(attachmentRegex, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const cleanNewDesc = newDescription
      .replace(imageRegex, "")
      .replace(attachmentRegex, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (cleanOldDesc !== cleanNewDesc) {
      updateOrCreateBuffer(
        data.taskId,
        data.projectId,
        data.userId,
        "description",
        cleanOldDesc,
        cleanNewDesc,
      );
    }

    if (hasAttachmentsChanged) {
      const allIds = [...new Set([...oldUniqueIds, ...newUniqueIds])];
      const assetMap = new Map<string, { filename: string; url: string }>();

      if (allIds.length > 0) {
        const assets = await db
          .select({ id: assetTable.id, filename: assetTable.filename })
          .from(assetTable)
          .where(inArray(assetTable.id, allIds));

        for (const asset of assets) {
          const apiUrl = process.env.KANEO_API_URL || "http://localhost:1337";
          const base = apiUrl.endsWith("/api") ? apiUrl : `${apiUrl}/api`;
          assetMap.set(asset.id, {
            filename: asset.filename,
            url: `${base}/asset/${asset.id}`,
          });
        }
      }

      const oldVal = oldUniqueIds
        .map((id) => {
          const asset = assetMap.get(id);
          const name = asset?.filename || `file-${id}`;
          const url =
            asset?.url ||
            `${process.env.KANEO_API_URL || "http://localhost:1337"}/api/asset/${id}`;
          return `<${url}|${name}>`;
        })
        .join(", ");

      const newVal = newUniqueIds
        .map((id) => {
          const asset = assetMap.get(id);
          const name = asset?.filename || `file-${id}`;
          const url =
            asset?.url ||
            `${process.env.KANEO_API_URL || "http://localhost:1337"}/api/asset/${id}`;
          return `<${url}|${name}>`;
        })
        .join(", ");

      updateOrCreateBuffer(
        data.taskId,
        data.projectId,
        data.userId,
        "attachments",
        oldVal,
        newVal,
      );
    }
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.description_changed:", err);
  }
});

subscribeToEvent<{
  taskId: string;
  projectId: string;
  userId: string;
  oldDueDate: Date | null;
  newDueDate: Date | null;
}>("task.due_date_changed", async (data) => {
  try {
    const oldVal = data.oldDueDate
      ? new Date(data.oldDueDate).toLocaleDateString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
        })
      : "";
    const newVal = data.newDueDate
      ? new Date(data.newDueDate).toLocaleDateString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
        })
      : "";
    updateOrCreateBuffer(
      data.taskId,
      data.projectId,
      data.userId,
      "dueDate",
      oldVal,
      newVal,
    );
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.due_date_changed:", err);
  }
});

subscribeToEvent<{
  taskId: string;
  projectId: string;
  userId: string;
  oldPriority: string;
  newPriority: string;
}>("task.priority_changed", async (data) => {
  try {
    updateOrCreateBuffer(
      data.taskId,
      data.projectId,
      data.userId,
      "priority",
      data.oldPriority,
      data.newPriority,
    );
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.priority_changed:", err);
  }
});

subscribeToEvent<{
  taskId: string;
  userId: string;
  oldEstimatedTime: number | null;
  newEstimatedTime: number | null;
}>("task.estimated_time_changed", async (data) => {
  try {
    const [task] = await db
      .select({ projectId: taskTable.projectId })
      .from(taskTable)
      .where(eq(taskTable.id, data.taskId))
      .limit(1);

    if (task) {
      const oldVal =
        data.oldEstimatedTime !== null ? String(data.oldEstimatedTime) : "";
      const newVal =
        data.newEstimatedTime !== null ? String(data.newEstimatedTime) : "";
      updateOrCreateBuffer(
        data.taskId,
        task.projectId,
        data.userId,
        "estimate",
        oldVal,
        newVal,
      );
    }
  } catch (err) {
    console.error("Lỗi khi xử lý buffer task.estimated_time_changed:", err);
  }
});

export default notification;
