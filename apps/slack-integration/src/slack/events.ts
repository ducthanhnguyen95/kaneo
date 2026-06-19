import type { App } from "@slack/bolt";
import { getKaneoTask, getSlackIntegrationByProject } from "../services/kaneo";
import { createTaskPreviewBlocks, type KaneoTask } from "../services/slack";
import { log } from "../utils/logger";

export function registerEvents(app: App): void {
  app.event("link_shared", async ({ event, client }) => {
    const { message_ts, channel, links } = event;
    const unfurls: Record<string, { blocks: Record<string, unknown>[] }> = {};

    log.info(
      `[Slack Unfurl] Link shared event received with ${links.length} links`,
    );

    for (const link of links) {
      const { url } = link;

      const processLinkUnfurl = async () => {
        try {
          const match = url.match(/\/tasks?\/([a-zA-Z0-9_-]+)/);
          if (!match) return;

          const taskId = match[1];
          log.info(
            `[Slack Unfurl] Extracted taskId: ${taskId} from url: ${url}`,
          );

          const task = (await getKaneoTask(taskId)) as KaneoTask | null;
          if (!task) {
            log.warn(`[Slack Unfurl] Task ${taskId} not found in Kaneo`);
            return;
          }

          const projectId = task.projectId;
          if (!projectId) {
            log.warn(`[Slack Unfurl] Task ${taskId} has no projectId`);
            return;
          }

          const integration = await getSlackIntegrationByProject(projectId);

          if (integration && !integration.isActive) {
            log.warn(
              `[Slack Unfurl] Slack integration explicitly disabled for project ${projectId}`,
            );
            unfurls[url] = {
              blocks: [
                {
                  type: "section",
                  text: {
                    type: "mrkdwn",
                    text: "⚠️ *Tích hợp Slack đã bị tạm dừng cho dự án này*",
                  },
                },
              ],
            };
            return;
          }

          unfurls[url] = {
            blocks: createTaskPreviewBlocks(task, undefined, url),
          };
        } catch (err) {
          log.error(`[Slack Unfurl] Error processing link ${url}:`, err);
        }
      };

      const timeoutPromise = new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error("Timeout")), 2000),
      );

      try {
        await Promise.race([processLinkUnfurl(), timeoutPromise]);
      } catch (err) {
        log.warn(
          `[Slack Unfurl] Timeout or error while unfurling link ${url}:`,
          err,
        );
      }
    }

    if (Object.keys(unfurls).length > 0) {
      try {
        await client.chat.unfurl({
          ts: message_ts,
          channel: channel,
          unfurls: unfurls as unknown as Record<string, { blocks: never[] }>,
        });
        log.info(
          `[Slack Unfurl] Successfully unfurled ${Object.keys(unfurls).length} links`,
        );
      } catch (err) {
        log.error("[Slack Unfurl] Error calling chat.unfurl:", err);
      }
    }
  });
}
