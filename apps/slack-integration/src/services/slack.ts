import type { App } from "@slack/bolt";
import { env } from "../config/env";
import { log } from "../utils/logger";
import { getKaneoTask, getSlackIntegrationByProject } from "./kaneo";

export interface KaneoTask {
  id: string;
  title: string;
  number: number | null;
  description: string | null;
  status: string;
  priority: string;
  startDate?: string | null;
  dueDate?: string | null;
  assigneeName?: string | null;
  assigneeId?: string | null;
  projectId: string;
  projectSlug?: string | null;
  projectName?: string | null;
  type: string;
}

export function getVisualWidth(str: string): number {
  let width = 0;
  let isBold = false;
  const normalizedStr = str.replace(/:[a-zA-Z0-9_-]+:/g, "⏰");
  for (let i = 0; i < normalizedStr.length; i++) {
    const char = normalizedStr[i];
    const code = normalizedStr.charCodeAt(i);

    if (code >= 0xd800 && code <= 0xdbff) {
      width += 2.2;
      i++;
      continue;
    }

    if (char === "*" || char === "`") {
      if (char === "*") {
        isBold = !isBold;
      }
      continue;
    }

    let charWidth = 0.5;
    let matched = true;

    if (char === " ") {
      charWidth = 0.4;
    } else if (char === " ") {
      charWidth = 0.55;
    } else if (char === "│" || char === "|") {
      charWidth = 0.4;
    } else if ("il1I".includes(char)) {
      charWidth = 0.25;
    } else if ("tfjr".includes(char)) {
      charWidth = 0.35;
    } else if ("mwMW".includes(char)) {
      charWidth = 0.85;
    } else if (char >= "A" && char <= "Z") {
      charWidth = 0.7;
    } else if (char >= "a" && char <= "z") {
      charWidth = 0.5;
    } else if (char >= "0" && char <= "9") {
      charWidth = 0.55;
    } else {
      matched = false;
    }

    if (matched) {
      if (isBold) charWidth *= 1.15;
      width += charWidth;
      continue;
    }

    if (code >= 0x2300 && code <= 0x32ff) {
      charWidth = 2.2;
    } else if (code >= 0x00c0 && code <= 0x1ef9) {
      charWidth = 0.5;
    } else {
      charWidth = 0.5;
    }

    if (isBold) charWidth *= 1.15;
    width += charWidth;
  }
  return width;
}

export function padRightVisual(str: string, targetWidth: number): string {
  const currentWidth = getVisualWidth(str);
  if (currentWidth >= targetWidth) return str;
  const needed = Math.round((targetWidth - currentWidth) / 0.55);
  return str + " ".repeat(needed);
}

export interface TaskData {
  task_id: string | number;
  task_name: string;
  task_url: string;
  project_name?: string;
  project_slug?: string;
  task_number?: string | number | null;
  assignee_name?: string;
  status?: string;
  priority?: string;
  start_date?: string | null;
  due_date?: string | null;
  description?: string;
  type?: string;
  labels?: string[];
}

export async function getSlackIdByEmail(
  email: string,
  app: App,
): Promise<string | null> {
  try {
    log.info(`[Slack Service] Looking up Slack ID for email: ${email}`);
    const result = await app.client.users.lookupByEmail({
      email: email,
    });

    if (result?.ok && result.user?.id) {
      log.info(
        `[Slack Service] Found Slack ID: ${result.user.id} for email: ${email}`,
      );
      return result.user.id;
    }

    return null;
  } catch (error: unknown) {
    const err = error as { data?: { error?: string } };
    if (err.data && err.data.error === "users_not_found") {
      log.warn(
        `[Slack Service] Email does not exist in Slack Workspace: ${email}`,
      );
      return null;
    }

    log.error(`[Slack Service] Error looking up email ${email}`, error);
    throw error;
  }
}

export async function sendTaskNotification(
  slackId: string,
  taskData: TaskData,
  app: App,
): Promise<boolean> {
  const { task_url, type = "task" } = taskData;

  const displayTypeLower = type.toLowerCase().replace(/[-_]/g, " ");

  try {
    log.info(`[Slack Service] Sending notification to Slack User: ${slackId}`);
    const text = `🆕 New ${displayTypeLower} assigned to you ${task_url}`;

    return await sendSlackDM(slackId, text, app);
  } catch (error) {
    log.error(
      `[Slack Service] Error sending notification to Slack User ID ${slackId}`,
      error,
    );
    throw error;
  }
}

export function createTaskPreviewBlocks(
  taskData: KaneoTask,
  headerText?: string,
  customUrl?: string,
): Record<string, unknown>[] {
  const title = taskData.title || "";
  const taskNumber = taskData.number ?? "";
  const projectSlug = taskData.projectSlug || "KAN";
  const projectName = taskData.projectName || "";
  const status = taskData.status || "to-do";
  const priority = taskData.priority || "no-priority";
  const type = taskData.type || "task";
  const assigneeName = taskData.assigneeName || "Unassigned";

  // Task URL resolution
  let taskUrl = customUrl || "";
  if (!taskUrl && taskData.id) {
    taskUrl = `${env.KANEO_CLIENT_URL || env.APP_URL || "http://localhost:5173"}/tasks/${taskData.id}`;
  }

  const normalizedType = type.toLowerCase().replace(/[-_]/g, " ");
  const typeEmojiMap: Record<string, string> = {
    story: ":kaneo_story:",
    task: ":kaneo_task:",
    bug: ":kaneo_bug:",
    "change request": ":kaneo_change_request:",
    change_request: ":kaneo_change_request:",
    "uat bug": ":kaneo_uat_bug:",
    uat_bug: ":kaneo_uat_bug:",
    other: ":kaneo_other:",
  };
  const typeEmoji = typeEmojiMap[normalizedType] || "☑️";

  const statusMap: Record<string, string> = {
    "to-do": "To Do",
    "in-progress": "In Progress",
    done: "Done",
    backlog: "Backlog",
  };
  const displayStatus = statusMap[status.toLowerCase()] || status;

  const priorityEmojiMap: Record<string, string> = {
    "no-priority": ":kaneo_priority_none: No priority",
    low: ":kaneo_priority_low: Low",
    medium: ":kaneo_priority_medium: Medium",
    high: ":kaneo_priority_high: High",
    urgent: ":kaneo_priority_urgent: Urgent",
  };
  const displayPriority = priorityEmojiMap[priority.toLowerCase()] || priority;

  const displayType = type.charAt(0).toUpperCase() + type.slice(1);
  const ticketId = taskNumber ? `${projectSlug}-${taskNumber}` : projectSlug;

  const W1 = 20;
  const W2 = 20;
  const sep = "       "; // Figure spaces

  const col1Label = padRightVisual("Status", W1);
  const col2Label = padRightVisual("Priority", W2);
  const col3Label = "Assignee";

  const col1Value = padRightVisual(`\`${displayStatus}\``, W1);
  const col2Value = padRightVisual(displayPriority, W2);
  const col3Value = `👤 ${assigneeName}`;

  const rowText = `${col1Label}${sep}${col2Label}${sep}${col3Label}\n${col1Value}${sep}${col2Value}${sep}${col3Value}`;

  const blocks: Record<string, unknown>[] = [];

  if (headerText) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: headerText,
      },
    });
  }

  blocks.push(
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${typeEmoji} *${projectName ? `[${projectName}] ` : ""}${title}*\n${displayType} ${ticketId} in Kaneo`,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: rowText,
      },
    },
    {
      type: "divider",
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: {
            type: "plain_text",
            text: "Open in Kaneo",
            emoji: true,
          },
          url: taskUrl,
          style: "primary",
          action_id: "open_in_kaneo_btn",
        },
        {
          type: "button",
          text: {
            type: "plain_text",
            text: "Summarize",
            emoji: true,
          },
          url: taskUrl,
          action_id: "summarize_btn",
        },
      ],
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `As of today at ${new Date().toLocaleTimeString("en-US", { timeZone: "Asia/Ho_Chi_Minh", hour: "numeric", minute: "2-digit" })}`,
        },
      ],
    },
  );

  return blocks;
}

export async function sendSlackDM(
  slackId: string,
  text: string,
  app: App,
  blocks?: Record<string, unknown>[],
): Promise<boolean> {
  if (
    !slackId ||
    typeof slackId !== "string" ||
    !/^[UWCDG][A-Z0-9]+$/.test(slackId.trim())
  ) {
    log.warn(
      `[Slack Service] Skipped sending DM because recipient Slack ID is invalid or empty: "${slackId}"`,
    );
    return false;
  }

  let richBlocks = blocks;

  if (!richBlocks && text) {
    const match = text.match(/https?:\/\/[^\s]+?\/tasks?\/([a-zA-Z0-9_-]+)/i);
    if (match) {
      const taskId = match[1];
      try {
        const task = await getKaneoTask(taskId);
        if (task) {
          const integration = await getSlackIntegrationByProject(
            task.projectId,
          );
          if (!integration || integration.isActive) {
            richBlocks = createTaskPreviewBlocks(task, text, match[0]);
          }
        }
      } catch (err) {
        log.error(
          "[Slack Service] Error intercepting task URL in sendSlackDM:",
          err,
        );
      }
    }
  }

  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await app.client.chat.postMessage({
        channel: slackId,
        text,
        ...(richBlocks
          ? {
              blocks: richBlocks as unknown as Record<string, unknown>[],
              unfurl_links: false,
              unfurl_media: false,
            }
          : {}),
      });
      if (response?.ok) {
        log.info(
          `[Slack Service] DM sent successfully to ${slackId} on attempt ${attempt}`,
        );
        return true;
      }
    } catch (error) {
      log.warn(
        `[Slack Service] DM attempt ${attempt} failed for ${slackId}:`,
        error,
      );
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } else {
        log.error(
          `[Slack Service] Failed to send DM to ${slackId} after ${maxRetries} attempts`,
          error,
        );
      }
    }
  }
  return false;
}

export async function sendSlackWebhook(
  webhookUrl: string,
  payload: unknown,
): Promise<boolean> {
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        log.info(
          `[Slack Service] Webhook sent successfully on attempt ${attempt}`,
        );
        return true;
      }

      const errorText = await response.text();
      log.error(
        `[Slack Service] Slack webhook failed with status ${response.status}: ${errorText}`,
      );

      if (response.status >= 400 && response.status < 500) {
        return false;
      }
    } catch (error) {
      log.warn(`[Slack Service] Webhook attempt ${attempt} failed:`, error);
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } else {
        log.error(
          `[Slack Service] Failed to send webhook after ${maxRetries} attempts`,
          error,
        );
      }
    }
  }
  return false;
}
