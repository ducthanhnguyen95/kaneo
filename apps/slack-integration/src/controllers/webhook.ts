import type { App } from "@slack/bolt";
import type { Request, Response } from "express";
import { pool } from "../config/db";
import {
  kaneoWebhookSchema,
  normalizeWebhookPayload,
} from "../schemas/webhook";
import { getSlackIdByEmail, sendTaskNotification } from "../services/slack";
import { log } from "../utils/logger";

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
      const { event_type, task_id, assignee_email } = normalized;

      const allowedEvents = ["task_assigned", "task.created"];
      if (event_type && !allowedEvents.includes(event_type)) {
        log.info(`[Webhook] Skipping unsupported event: ${event_type}`);
        return res.status(200).json({
          success: true,
          message: `Event '${event_type}' received but no processing required.`,
        });
      }

      if (!assignee_email) {
        log.info("[Webhook] Task is unassigned. Skipping notification.");
        return res.status(200).json({
          success: true,
          message: "Task is unassigned, notification skipped.",
        });
      }

      log.info(`[Database] Looking up mapping for email: ${assignee_email}`);
      const dbResult = await pool.query(
        'SELECT slack_id FROM "slack-integration".user_mapping WHERE email = $1',
        [assignee_email.toLowerCase()],
      );

      let slackId = "";

      if (dbResult.rows.length > 0) {
        slackId = dbResult.rows[0].slack_id;
        log.info(`[Database] [HIT] Found existing Slack ID: ${slackId}`);
      } else {
        log.info(
          "[Database] [MISS] Email not mapped in DB. Looking up via Slack API...",
        );
        const foundSlackId = await getSlackIdByEmail(assignee_email, app);

        if (!foundSlackId) {
          log.warn(
            `[Webhook] Unable to map email '${assignee_email}' to any Slack ID.`,
          );
          return res.status(404).json({
            success: false,
            error: `Email '${assignee_email}' does not match any Slack account in the Workspace.`,
          });
        }

        slackId = foundSlackId;
        log.info(
          `[Database] Saving new mapping: ${assignee_email} -> ${slackId}`,
        );
        await pool.query(
          'INSERT INTO "slack-integration".user_mapping (email, slack_id) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET slack_id = EXCLUDED.slack_id',
          [assignee_email, slackId],
        );
        log.info("[Database] Mapping saved successfully!");
      }

      const isSent = await sendTaskNotification(slackId, normalized, app);

      if (isSent) {
        return res.status(200).json({
          success: true,
          message: "Notification message sent successfully via Slack Bot.",
          data: {
            email: assignee_email,
            slack_id: slackId,
            task_id: task_id,
          },
        });
      }
      return res.status(500).json({
        success: false,
        error: "Failed to send Slack message despite finding Slack ID.",
      });
    } catch (error: any) {
      log.error(
        "[Webhook] A critical error occurred while processing Webhook",
        error,
      );
      return res.status(500).json({
        success: false,
        error: "Internal server error while processing Webhook.",
        details: error.message,
      });
    }
  };
}
