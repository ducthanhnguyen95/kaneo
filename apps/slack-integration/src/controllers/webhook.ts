import type { App } from "@slack/bolt";
import type { Request, Response } from "express";
import { pool } from "../config/db";
import { env } from "../config/env";
import {
  kaneoWebhookSchema,
  normalizeWebhookPayload,
} from "../schemas/webhook";
import {
  getSlackIdByEmail,
  sendSlackDM,
  sendSlackWebhook,
  sendTaskNotification,
} from "../services/slack";
import { log } from "../utils/logger";

function formatEstimate(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "")
    return "(Không có)";
  const rawNum = Number(value);
  if (Number.isNaN(rawNum)) return String(value);

  const totalMinutes = Math.round(rawNum);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0) {
    return `${hours}h${minutes}m`;
  }
  return `${minutes}m`;
}

function convertMarkdownLinksToSlack(text: string): string {
  if (!text) return "";
  // regex match [text](url) exclude images (starts with !)
  return text.replace(
    /(?<!!)\[([^\]]+)\]\((https?:\/\/[^\s]+)\)/g,
    (_match, linkText, url) => {
      let cleanUrl = url.trim();
      // Handle balanced parentheses for markdown links containing parenthesis (e.g. Wikipedia or nested parameters)
      while (cleanUrl.endsWith(")")) {
        const openCount = (cleanUrl.match(/\(/g) || []).length;
        const closeCount = (cleanUrl.match(/\)/g) || []).length;
        if (closeCount > openCount) {
          cleanUrl = cleanUrl.slice(0, -1);
        } else {
          break;
        }
      }
      const trimmedText = linkText.trim();
      if (
        trimmedText === cleanUrl ||
        trimmedText.startsWith("http://") ||
        trimmedText.startsWith("https://")
      ) {
        return cleanUrl;
      }
      return `<${cleanUrl}|${trimmedText}>`;
    },
  );
}

async function formatCommentAssets(comment: string): Promise<string> {
  if (!comment) return "";

  const imageRegex =
    /!\[([^\]]*)\]\((?:https?:\/\/[^/]+)?\/api\/asset\/([a-zA-Z0-9_-]+)\)/g;
  const attachmentRegex = /<kaneo-attachment\s+[^>]*url="([^"]+)"[^>]*>/g;

  let formatted = comment;

  // 1. Process images
  const imageMatches = [...comment.matchAll(imageRegex)];
  for (const match of imageMatches) {
    const fullMatch = match[0];
    const altText = match[1];
    const assetId = match[2];

    let filename = altText || "image";
    let url = "";

    try {
      const res = await pool.query(
        'SELECT filename FROM "asset" WHERE id = $1',
        [assetId],
      );
      if (res.rows.length > 0) {
        filename = res.rows[0].filename;
      }
    } catch (err) {
      log.error(`[Webhook] Error resolving asset for id ${assetId}:`, err);
    }

    const apiUrl = process.env.KANEO_API_URL || "http://localhost:1337";
    const base = apiUrl.endsWith("/api") ? apiUrl : `${apiUrl}/api`;
    url = `${base}/asset/${assetId}`;

    formatted = formatted.replace(fullMatch, `<${url}|${filename}>`);
  }

  // 2. Process kaneo-attachment tags
  const attachmentMatches = [...comment.matchAll(attachmentRegex)];
  for (const match of attachmentMatches) {
    const fullMatch = match[0];
    const fullUrl = match[1];

    const assetIdMatch = fullUrl.match(/\/api\/asset\/([a-zA-Z0-9_-]+)/);
    const assetId = assetIdMatch ? assetIdMatch[1] : null;

    let filename = "";
    const filenameAttrMatch = fullMatch.match(/filename="([^"]+)"/);
    if (filenameAttrMatch) {
      filename = filenameAttrMatch[1];
    }

    if (assetId) {
      try {
        const res = await pool.query(
          'SELECT filename FROM "asset" WHERE id = $1',
          [assetId],
        );
        if (res.rows.length > 0) {
          filename = res.rows[0].filename;
        }
      } catch (err) {
        log.error(`[Webhook] Error resolving asset for id ${assetId}:`, err);
      }
    }

    if (!filename) filename = "attachment";

    const apiUrl = process.env.KANEO_API_URL || "http://localhost:1337";
    const base = apiUrl.endsWith("/api") ? apiUrl : `${apiUrl}/api`;
    const finalUrl = assetId ? `${base}/asset/${assetId}` : fullUrl;

    formatted = formatted.replace(fullMatch, `<${finalUrl}|${filename}>`);
  }

  return formatted;
}

function formatSlackCommentBody(formattedComment: string): string {
  if (!formattedComment) return "";

  const assetMatches = [
    ...formattedComment.matchAll(
      /<(https?:\/\/[^/]+)?\/api\/asset\/([a-zA-Z0-9_-]+)\|([^>]+)>/g,
    ),
  ];

  let cleanText = formattedComment;
  const files: string[] = [];

  for (const match of assetMatches) {
    cleanText = cleanText.replace(match[0], "");
    files.push(match[0]);
  }

  // Clean up whitespace & multiple newlines
  cleanText = cleanText.replace(/\n{3,}/g, "\n\n").trim();

  let finalBody = cleanText ? `"${cleanText}"` : "";
  if (files.length > 0) {
    const filesList = files.map((file) => `📎 ${file}`).join("\n");
    if (finalBody) {
      finalBody += `\n${filesList}`;
    } else {
      finalBody = filesList;
    }
  }

  return finalBody;
}

async function formatCommentMentions(comment: string | null): Promise<string> {
  if (!comment) return "";

  // Format inline files & images first
  let formatted = await formatCommentAssets(comment);

  const mentionRegex = /<mention\s+id="([^"]+)">([^<]+)<\/mention>/g;
  const matches = [...formatted.matchAll(mentionRegex)];
  if (matches.length === 0) return formatted;

  for (const match of matches) {
    const fullTag = match[0];
    const userId = match[1];
    const fallbackText = match[2];

    try {
      const res = await pool.query('SELECT email FROM "user" WHERE id = $1', [
        userId,
      ]);
      if (res.rows.length > 0) {
        const email = res.rows[0].email;
        const mappingRes = await pool.query(
          'SELECT slack_id FROM "slack-integration".user_mapping WHERE email = $1',
          [email.toLowerCase()],
        );
        if (mappingRes.rows.length > 0) {
          const slackId = mappingRes.rows[0].slack_id;
          formatted = formatted.replace(fullTag, `<@${slackId}>`);
          continue;
        }
      }
    } catch (err) {
      log.error(`[Webhook] Error resolving mention for userId ${userId}:`, err);
    }

    formatted = formatted.replace(fullTag, fallbackText);
  }

  return formatted;
}

export function handleKaneoWebhook(app: App) {
  return async (req: Request, res: Response): Promise<Response | undefined> => {
    const parseResult = kaneoWebhookSchema.safeParse(req.body);

    if (!parseResult.success) {
      log.warn(
        "[Webhook] Received invalid payload or missing required fields",
        {
          errors: parseResult.error.format(),
          body: req.body,
        },
      );
      return res.status(400).json({
        success: false,
        error: "Invalid payload structure",
        details: parseResult.error.format(),
      });
    }

    try {
      log.info("--------------------------------------------------");
      log.info("[Webhook] Received valid POST request from Kaneo Webhook...");

      const normalized = normalizeWebhookPayload(parseResult.data);
      const {
        event_type,
        task_id,
        task_name,
        task_url,
        project_name,
        project_slug,
        task_number,
        status,
        assignee_email,
        actor_email,
        actor_name,
        followers_emails,
        comment,
        mentions,
        oldStatus,
        newStatus,
        sprint_name,
        webhook_url,
        tasks,
        due_date,
        changes,
        daily_digest_time,
      } = normalized;

      const allowedEvents = [
        "task_assigned",
        "task.created",
        "task.assignee_changed",
        "task.status_changed",
        "task.comment_created",
        "task.due_date_reminder",
        "task.overdue_warning",
        "daily_digest",
        "task.updated",
      ];

      if (event_type && !allowedEvents.includes(event_type)) {
        log.info(`[Webhook] Skipping unsupported event: ${event_type}`);
        return res.status(200).json({
          success: true,
          message: `Event '${event_type}' received but no processing required.`,
        });
      }

      // Helper function to resolve Slack ID from email
      const getSlackIdsForEmails = async (
        emails: string[],
      ): Promise<string[]> => {
        const uniqueEmails = [
          ...new Set(emails.filter(Boolean).map((e) => e.toLowerCase())),
        ];
        const results = await Promise.all(
          uniqueEmails.map(async (email) => {
            try {
              const dbResult = await pool.query(
                'SELECT slack_id FROM "slack-integration".user_mapping WHERE email = $1',
                [email],
              );
              if (dbResult.rows.length > 0) {
                return dbResult.rows[0].slack_id;
              }
              const slackId = await getSlackIdByEmail(email, app);
              if (slackId) {
                await pool.query(
                  'INSERT INTO "slack-integration".user_mapping (email, slack_id) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET slack_id = EXCLUDED.slack_id',
                  [email, slackId],
                );
                return slackId;
              }
            } catch (err) {
              log.error(
                `[Webhook] Error resolving Slack ID for email ${email}:`,
                err,
              );
            }
            return null;
          }),
        );
        return results.filter((id): id is string => !!id);
      };

      // 1. Daily Digest Event
      if (event_type === "daily_digest") {
        log.info(
          `[Webhook] Processing daily digest for project ${project_name}...`,
        );
        if (!webhook_url) {
          return res.status(400).json({
            success: false,
            error: "webhook_url is required for daily_digest event",
          });
        }

        const now = new Date();
        const formattedDate = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Ho_Chi_Minh",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        }).format(now);
        const headerTitle = `Tóm tắt hàng ngày ${formattedDate} ${sprint_name}`;

        const blocks: Record<string, unknown>[] = [
          {
            type: "header",
            text: {
              type: "plain_text",
              text: headerTitle,
              emoji: true,
            },
          },
        ];

        if (tasks.length === 0) {
          blocks.push({
            type: "section",
            text: {
              type: "mrkdwn",
              text: "_Không có task nào đang hoạt động trong sprint này._",
            },
          });
        } else {
          // 1. Calculate Stats (only for 4 components: Total Active Tasks, To Do, In Progress, Done)
          const totalActiveTasks = tasks.length;
          const statusCounts = {
            "to-do": 0,
            "in-progress": 0,
            done: 0,
          };
          for (const t of tasks) {
            const st = t.status.toLowerCase();
            if (st === "to-do" || st === "todo") {
              statusCounts["to-do"]++;
            } else if (
              st === "in-progress" ||
              st === "inprogress" ||
              st === "in_progress"
            ) {
              statusCounts["in-progress"]++;
            } else if (st === "done") {
              statusCounts.done++;
            }
          }

          const statsItems: string[] = [
            `📋 *Total Active Tasks*: *${totalActiveTasks}*`,
            `🔵 *To Do*: *${statusCounts["to-do"]}*`,
            `🟡 *In Progress*: *${statusCounts["in-progress"]}*`,
            `✅ *Done*: *${statusCounts.done}*`,
          ];

          blocks.push({
            type: "section",
            text: {
              type: "mrkdwn",
              text: statsItems.join("    |    "),
            },
          });

          // 2. Sort Tasks by Priority Descending
          const priorityWeight: Record<string, number> = {
            urgent: 4,
            high: 3,
            medium: 2,
            low: 1,
            "no-priority": 0,
          };

          const sortedTasks = [...tasks].sort((a, b) => {
            const pA = priorityWeight[a.priority?.toLowerCase() ?? "low"] ?? 1;
            const pB = priorityWeight[b.priority?.toLowerCase() ?? "low"] ?? 1;
            if (pB !== pA) {
              return pB - pA;
            }
            const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
            const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
            return timeB - timeA;
          });

          // 3. Display Tasks list (flat list like sprint view)
          const _priorityTextMap: Record<string, string> = {
            "no-priority": "No Priority",
            low: "Low",
            medium: "Medium",
            high: "High",
            urgent: "Urgent",
          };

          const priorityEmojiMap: Record<string, string> = {
            "no-priority": ":kaneo_priority_none:",
            low: ":kaneo_priority_low:",
            medium: ":kaneo_priority_medium:",
            high: ":kaneo_priority_high:",
            urgent: ":kaneo_priority_urgent:",
          };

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

          const displayStatusName = (st: string): string => {
            const statusMap: Record<string, string> = {
              "to-do": "To Do",
              "in-progress": "In Progress",
              "in-review": "In Review",
              done: "Done",
              backlog: "Backlog",
            };
            const key = st.toLowerCase();
            if (statusMap[key]) return statusMap[key];

            return st
              .split(/[-_\s]+/)
              .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
              .join(" ");
          };

          const formatDueDate = (dateStr?: string | null): string => {
            if (!dateStr) return "";
            const date = new Date(dateStr);
            if (Number.isNaN(date.getTime())) return "";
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
            return `${months[date.getUTCMonth()]} ${date.getUTCDate()}`;
          };

          blocks.push({
            type: "divider",
          });

          const tasksToDisplay = sortedTasks.slice(0, 15);
          for (const t of tasksToDisplay) {
            const pVal = t.priority?.toLowerCase() ?? "no-priority";
            const pEmoji = priorityEmojiMap[pVal] || ":kaneo_priority_none:";

            const tVal = (t.type || "task").toLowerCase();
            const tEmoji = typeEmojiMap[tVal] || "⚙️";

            const statusName = displayStatusName(t.status).toUpperCase();

            const tTyped = t as {
              id: string;
              title: string;
              number: number | string | null;
              status: string;
              priority: string;
              assigneeName: string;
              updatedAt: string;
              task_url: string;
              type?: string | null;
              dueDate?: string | null;
            };

            const displayTitle =
              tTyped.title.length > 20
                ? `${tTyped.title.slice(0, 20)}...`
                : tTyped.title;

            const metadataParts = [`\`${statusName}\``];
            if (tTyped.dueDate) {
              metadataParts.push(formatDueDate(tTyped.dueDate));
            }
            metadataParts.push(tTyped.assigneeName);
            const rightColumnText = metadataParts.join("  •  ");

            blocks.push(
              {
                type: "section",
                fields: [
                  {
                    type: "mrkdwn",
                    text: `${pEmoji} ${tEmoji}  *<${tTyped.task_url}|${project_slug}-${tTyped.number}>* ${displayTitle}`,
                  },
                  {
                    type: "mrkdwn",
                    text: rightColumnText,
                  },
                ],
              },
              {
                type: "divider",
              },
            );
          }

          if (sortedTasks.length > 15) {
            blocks.push(
              {
                type: "section",
                text: {
                  type: "mrkdwn",
                  text: `*... và còn ${sortedTasks.length - 15} task khác.*`,
                },
              },
              {
                type: "divider",
              },
            );
          }

          // 4. View in Kaneo Dashboard Button
          const clientUrl =
            env.KANEO_CLIENT_URL || env.APP_URL || "http://localhost:5173";
          const projectUrl = `${clientUrl}/dashboard/workspace/ws/project/${task_id}`;

          blocks.push({
            type: "actions",
            elements: [
              {
                type: "button",
                text: {
                  type: "plain_text",
                  text: "↗ View in Kaneo Dashboard",
                  emoji: true,
                },
                style: "primary",
                url: projectUrl,
              },
            ],
          });

          // 5. Context Footer
          blocks.push({
            type: "divider",
          });

          const rawTime = daily_digest_time || "09:00";
          let formattedTime = rawTime;
          try {
            const [hourStr, minuteStr] = rawTime.split(":");
            const hour = Number.parseInt(hourStr, 10);
            const minute = Number.parseInt(minuteStr, 10);
            if (!Number.isNaN(hour) && !Number.isNaN(minute)) {
              const ampm = hour >= 12 ? "PM" : "AM";
              const displayHour = hour % 12 || 12;
              const displayMinute = minute < 10 ? `0${minute}` : minute;
              formattedTime = `${displayHour}:${displayMinute} ${ampm}`;
            }
          } catch {
            formattedTime = "9:00 AM";
          }

          blocks.push({
            type: "context",
            elements: [
              {
                type: "mrkdwn",
                text: `As of today at ${formattedTime}  •  Automated by Kaneo`,
              },
            ],
          });
        }

        const success = await sendSlackWebhook(webhook_url, {
          text: headerTitle,
          blocks,
        });

        return res.status(200).json({
          success,
          message: success
            ? "Daily digest webhook sent successfully"
            : "Failed to send daily digest webhook",
        });
      }

      // 1b. Task Updated Event
      if (event_type === "task.updated") {
        log.info(`[Webhook] Processing task update for task ${task_name}...`);
        if (changes && Object.keys(changes).length > 0) {
          const recipientEmails = new Set<string>();
          if (assignee_email) recipientEmails.add(assignee_email.toLowerCase());
          for (const email of followers_emails) {
            if (email) recipientEmails.add(email.toLowerCase());
          }
          // BR-04: Tránh tự tương tác
          if (actor_email) {
            recipientEmails.delete(actor_email.toLowerCase());
          }

          if (recipientEmails.size > 0) {
            const slackIds = await getSlackIdsForEmails([...recipientEmails]);

            let changesText = "";
            const fieldLabels: Record<string, string> = {
              title: "Title",
              description: "Description",
              priority: "Priority",
              startDate: "Start Date",
              dueDate: "Due Date",
              attachments: "Attachment",
              estimate: "Estimate",
            };

            for (const key of Object.keys(changes)) {
              if (fieldLabels[key]) {
                const label = fieldLabels[key];
                const changeItem = changes[key] as {
                  oldValue: string;
                  newValue: string;
                };
                let oldVal = changeItem.oldValue || "(Không có)";
                let newVal = changeItem.newValue || "(Không có)";
                if (key === "estimate") {
                  oldVal = formatEstimate(changeItem.oldValue);
                  newVal = formatEstimate(changeItem.newValue);
                }
                oldVal = convertMarkdownLinksToSlack(oldVal);
                newVal = convertMarkdownLinksToSlack(newVal);
                if (oldVal !== newVal) {
                  changesText += `\n• *${label}*: ${oldVal} → ${newVal}`;
                }
              }
            }

            if (changesText) {
              const text = `📝 *<${task_url}|[${project_slug}-${task_number}] ${task_name}>* đã được cập nhật bởi *${actor_name || "Hệ thống"}*:${changesText}`;
              await Promise.all(
                slackIds.map((slackId) =>
                  sendSlackDM(slackId, text, app).catch((err) =>
                    log.error(
                      `[Webhook] Error sending update DM to ${slackId}:`,
                      err,
                    ),
                  ),
                ),
              );
              return res.status(200).json({
                success: true,
                message: `Task update notifications sent to ${slackIds.length} users`,
              });
            }
          }
        }
        return res.status(200).json({
          success: true,
          message: "Task updated event processed, no notifications sent",
        });
      }

      // Resolve actor Slack tag
      let actorSlackTag = actor_name || "Hệ thống";
      if (actor_email) {
        const [actorSlackId] = await getSlackIdsForEmails([actor_email]);
        if (actorSlackId) {
          actorSlackTag = `<@${actorSlackId}>`;
        }
      }

      // 2. Assignee Changed (Gán việc)
      if (
        event_type === "task.assignee_changed" ||
        event_type === "task_assigned"
      ) {
        if (assignee_email) {
          // BR-04: Tránh tự tương tác
          if (assignee_email.toLowerCase() === actor_email?.toLowerCase()) {
            log.info(
              "[Webhook] Actor and Assignee are the same. Skipping self-notification.",
            );
            return res.status(200).json({
              success: true,
              message: "Self-assignment skipped.",
            });
          }

          const [slackId] = await getSlackIdsForEmails([assignee_email]);
          if (slackId) {
            try {
              const text = `Bạn vừa được gán vào: *<${task_url}|[${project_slug}-${task_number}] ${task_name}>* bởi *${actor_name || "Hệ thống"}*.`;
              await sendSlackDM(slackId, text, app);
            } catch (err) {
              log.error(
                `[Webhook] Error sending assignment DM to ${slackId}:`,
                err,
              );
            }
            return res
              .status(200)
              .json({ success: true, message: "Assignee DM sent" });
          }
        }
      }

      // 3. Status Changed (Đổi trạng thái)
      if (event_type === "task.status_changed") {
        const recipientEmails = new Set<string>();
        if (assignee_email) recipientEmails.add(assignee_email.toLowerCase());
        for (const email of followers_emails) {
          if (email) recipientEmails.add(email.toLowerCase());
        }
        // BR-04: Tránh tự tương tác
        if (actor_email) {
          recipientEmails.delete(actor_email.toLowerCase());
        }

        if (recipientEmails.size > 0) {
          const slackIds = await getSlackIdsForEmails([...recipientEmails]);
          const text = `Cập nhật trạng thái: Người dùng *${actor_name || "Hệ thống"}* đã chuyển trạng thái ticket *<${task_url}|[${project_slug}-${task_number}] ${task_name}>* từ *${oldStatus || "Không rõ"}* sang *${newStatus || status}*.`;
          await Promise.all(
            slackIds.map((slackId) =>
              sendSlackDM(slackId, text, app).catch((err) =>
                log.error(
                  `[Webhook] Error sending status change DM to ${slackId}:`,
                  err,
                ),
              ),
            ),
          );
          return res.status(200).json({
            success: true,
            message: `Status change DMs sent to ${slackIds.length} users`,
          });
        }
      }

      // 4. Comment Created (Nhắc tên / Bình luận thường)
      if (event_type === "task.comment_created") {
        const mentionEmails = mentions.map((m) => m.email).filter(Boolean);
        const mentionSlackIds = await getSlackIdsForEmails(mentionEmails);

        const formattedComment = await formatCommentMentions(comment);
        const formattedBody = formatSlackCommentBody(formattedComment);
        const finalBody = convertMarkdownLinksToSlack(formattedBody);

        // Send mention DMs
        await Promise.all(
          mentionSlackIds.map((slackId) => {
            const text = `💬 ${actorSlackTag} đã nhắc tên bạn trong một bình luận tại ticket *<${task_url}|[${project_slug}-${task_number}] ${task_name}>*:\n${finalBody}`;
            return sendSlackDM(slackId, text, app).catch((err) =>
              log.error(
                `[Webhook] Error sending mention DM to ${slackId}:`,
                err,
              ),
            );
          }),
        );

        // Send standard comment DMs to followers and assignee
        const otherEmails = new Set<string>();
        if (assignee_email) otherEmails.add(assignee_email.toLowerCase());
        for (const email of followers_emails) {
          if (email) otherEmails.add(email.toLowerCase());
        }
        // Exclude actor and mentioned users (BR-04, avoid duplicate messages)
        if (actor_email) otherEmails.delete(actor_email.toLowerCase());
        for (const email of mentionEmails) {
          if (email) otherEmails.delete(email.toLowerCase());
        }

        if (otherEmails.size > 0) {
          const otherSlackIds = await getSlackIdsForEmails([...otherEmails]);
          const text = `💬 Có bình luận mới tại ticket bạn đang theo dõi/xử lý *<${task_url}|[${project_slug}-${task_number}] ${task_name}>* từ *${actor_name || "Hệ thống"}*:\n${finalBody}`;
          await Promise.all(
            otherSlackIds.map((slackId) =>
              sendSlackDM(slackId, text, app).catch((err) =>
                log.error(
                  `[Webhook] Error sending comment update DM to ${slackId}:`,
                  err,
                ),
              ),
            ),
          );
        }

        return res
          .status(200)
          .json({ success: true, message: "Comment notifications sent" });
      }

      // 5. Due Date Reminder (Nhắc nhở hạn chót)
      if (event_type === "task.due_date_reminder") {
        if (assignee_email) {
          const [slackId] = await getSlackIdsForEmails([assignee_email]);
          if (slackId) {
            const formattedDueDate = due_date
              ? new Date(due_date).toLocaleDateString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })
              : "chưa xác định";
            try {
              const text = `⚠️ *[Nhắc nhở hạn chót]* Ticket của bạn *<${task_url}|[${project_slug}-${task_number}] ${task_name}>* sắp đến hạn vào ngày *${formattedDueDate}*. Vui lòng cập nhật tiến độ công việc.`;
              await sendSlackDM(slackId, text, app);
            } catch (err) {
              log.error(
                `[Webhook] Error sending due date reminder DM to ${slackId}:`,
                err,
              );
            }
            return res
              .status(200)
              .json({ success: true, message: "Due date reminder sent" });
          }
        }
      }

      // 6. Overdue Warning (Cảnh báo quá hạn)
      if (event_type === "task.overdue_warning") {
        const overdueRecipients = new Set<string>();
        if (assignee_email) overdueRecipients.add(assignee_email);
        for (const email of followers_emails) {
          overdueRecipients.add(email);
        }

        if (overdueRecipients.size > 0) {
          const slackIds = await getSlackIdsForEmails([...overdueRecipients]);
          const text = `🚨 *[Cảnh báo quá hạn]* *<${task_url}|[${project_slug}-${task_number}] ${task_name}>* đã quá hạn ngày nhưng chưa được hoàn thành.`;
          await Promise.all(
            slackIds.map((slackId) =>
              sendSlackDM(slackId, text, app).catch((err) =>
                log.error(
                  `[Webhook] Error sending overdue DM to ${slackId}:`,
                  err,
                ),
              ),
            ),
          );
          return res
            .status(200)
            .json({ success: true, message: "Overdue warnings sent" });
        }
      }

      // Fallback: Default assignee card if none of above matches
      if (assignee_email) {
        // BR-04: Tránh tự tương tác
        if (assignee_email.toLowerCase() === actor_email?.toLowerCase()) {
          log.info(
            `[Webhook] Actor and Assignee are the same for event ${event_type}. Skipping self-notification.`,
          );
          return res.status(200).json({
            success: true,
            message: "Self-assignment skipped.",
          });
        }

        const [slackId] = await getSlackIdsForEmails([assignee_email]);
        if (slackId) {
          await sendTaskNotification(slackId, normalized, app);
          return res
            .status(200)
            .json({ success: true, message: "Default assignee card sent" });
        }
      }

      return res.status(200).json({
        success: true,
        message: "No notification sent (no assignee or followers matched).",
      });
    } catch (error: unknown) {
      log.error(
        "[Webhook] A critical error occurred while processing Webhook",
        error,
      );
      return res.status(500).json({
        success: false,
        error: "Internal server error while processing Webhook.",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  };
}
