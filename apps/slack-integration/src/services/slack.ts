import type { App } from "@slack/bolt";
import { log } from "../utils/logger";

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
  } catch (error: any) {
    if (error.data && error.data.error === "users_not_found") {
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
  const {
    task_name,
    task_url,
    project_name = "Product Design",
    project_slug = "PD",
    task_number = "",
    assignee_name = "Unassigned",
    status = "to-do",
    priority = "no-priority",
    start_date = null,
    due_date = null,
    description = "",
    labels = [],
  } = taskData;

  const formatDateMockup = (
    dateStr: string | null,
    fallback: string,
  ): string => {
    if (!dateStr) return fallback;
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return fallback;
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const month = months[d.getMonth()];
    const day = d.getDate();
    const year = d.getFullYear();
    return `${month} ${day}, ${year}`;
  };

  const statusEmojiMap: Record<string, string> = {
    "to-do": "🔵",
    "in-progress": "🟡",
    done: "🟢",
    backlog: "⚪",
  };
  const statusMap: Record<string, string> = {
    "to-do": "To Do",
    "in-progress": "In Progress",
    done: "Done",
    backlog: "Backlog",
  };
  const statusEmoji = statusEmojiMap[status.toLowerCase()] || "🔵";
  const displayStatus = statusMap[status.toLowerCase()] || status;

  const priorityMap: Record<string, string> = {
    "no-priority": "No priority",
    low: "Low",
    medium: "Medium",
    high: "High",
    urgent: "Urgent",
  };
  const displayPriority = priorityMap[priority.toLowerCase()] || priority;

  const displayLabels =
    labels.length > 0 ? labels.map((l) => `\`${l}\``).join("  ") : "`None`";

  const displayDesc = description.trim()
    ? description.length > 200
      ? `${description.slice(0, 197)}...`
      : description
    : "No description provided.";

  try {
    log.info(`[Slack Service] Sending notification to Slack User: ${slackId}`);

    const titleText = task_number
      ? `*<${task_url}|[${project_slug}-${task_number}]>  ${task_name}*`
      : `*<${task_url}|[${project_slug}]>  ${task_name}*`;

    const getVisualWidth = (str: string): number => {
      let width = 0;
      let isBold = false;
      for (let i = 0; i < str.length; i++) {
        const char = str[i];
        const code = str.charCodeAt(i);

        if (code >= 0xd800 && code <= 0xdbff) {
          width += 2.2;
          i++;
          continue;
        }

        if (char === "*") {
          isBold = !isBold;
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
    };

    const padRightVisual = (str: string, targetWidth: number): string => {
      const currentWidth = getVisualWidth(str);
      if (currentWidth >= targetWidth) return str;
      const needed = Math.round((targetWidth - currentWidth) / 0.55);
      return str + " ".repeat(needed);
    };

    const priorityEmojiMap: Record<string, string> = {
      "no-priority": "⚪",
      low: "🟢",
      medium: "🟡",
      high: "🟠",
      urgent: "🔴",
    };
    const priorityEmoji = priorityEmojiMap[priority.toLowerCase()] || "⚪";

    const W1 = 20;
    const W2 = 20;
    const sep = "       ";

    const col1Label = padRightVisual("*Status*", W1);
    const col2Label = padRightVisual("*Priority*", W2);
    const col3Label = "*Project*";

    const col1Value = padRightVisual(`${statusEmoji} ${displayStatus}`, W1);
    const col2Value = padRightVisual(`${priorityEmoji} ${displayPriority}`, W2);
    const col3Value = `📁 ${project_name}`;

    const row1Text = `${col1Label}${sep}${col2Label}${sep}${col3Label}\n${col1Value}${sep}${col2Value}${sep}${col3Value}`;

    const row2Col1Label = padRightVisual("*Assignee*", W1);
    const row2Col2Label = padRightVisual("*Start Date*", W2);
    const row2Col3Label = "*Due Date*";

    const row2Col1Value = padRightVisual(`👤 ${assignee_name}`, W1);
    const row2Col2Value = padRightVisual(
      `📅 ${formatDateMockup(start_date, "No start date")}`,
      W2,
    );
    const row2Col3Value = `⏳ ${formatDateMockup(due_date, "No due date")}`;

    const row2Text = `${row2Col1Label}${sep}${row2Col2Label}${sep}${row2Col3Label}\n${row2Col1Value}${sep}${row2Col2Value}${sep}${row2Col3Value}`;

    const blocks = [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: ":new: *New task assigned to you*",
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `${titleText}\n\n${displayDesc}`,
        },
      },
      {
        type: "divider",
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: row1Text,
        },
      },
      {
        type: "divider",
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: row2Text,
        },
      },
      {
        type: "divider",
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*Labels*\n${displayLabels}`,
        },
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: {
              type: "plain_text",
              text: "    🔗 Open in Kaneo    ",
              emoji: true,
            },
            url: task_url,
            style: "primary",
            action_id: "view_kaneo_task_btn",
          },
          {
            type: "button",
            text: {
              type: "plain_text",
              text: "    💬 Add Comment    ",
              emoji: true,
            },
            url: `${task_url}#comments`,
            action_id: "add_comment_btn",
          },
          {
            type: "button",
            text: {
              type: "plain_text",
              text: "        •••        ",
              emoji: true,
            },
            url: task_url,
            action_id: "more_options_btn",
          },
        ],
      },
      {
        type: "divider",
      },
      {
        type: "context",
        elements: [
          {
            type: "mrkdwn",
            text: `You received this because you are assigned to this task in *${project_slug}* project.`,
          },
        ],
      },
    ];

    const response = await app.client.chat.postMessage({
      channel: slackId,
      text: `🆕 New task assigned to you: ${task_name}`,
      blocks: blocks,
    });

    if (response?.ok) {
      log.info(
        `[Slack Service] Successfully sent notification to Slack User ID: ${slackId}`,
      );
      return true;
    }

    return false;
  } catch (error) {
    log.error(
      `[Slack Service] Error sending notification to Slack User ID ${slackId}`,
      error,
    );
    throw error;
  }
}

export async function sendSlackDM(
  slackId: string,
  text: string,
  app: App,
  blocks?: any[],
): Promise<boolean> {
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await app.client.chat.postMessage({
        channel: slackId,
        text,
        ...(blocks ? { blocks } : {}),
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
  payload: any,
): Promise<boolean> {
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.ok) {
        log.info(
          `[Slack Service] Webhook sent successfully on attempt ${attempt}`,
        );
        return true;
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
