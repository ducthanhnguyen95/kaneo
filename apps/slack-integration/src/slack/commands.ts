import type { App } from "@slack/bolt";
import { env } from "../config/env";
import { getKaneoProjects } from "../services/kaneo";
import { log } from "../utils/logger";

export function registerCommands(app: App): void {
  app.command("/kaneo", async ({ command, ack, respond }) => {
    await ack();
    try {
      const text = command.text ? command.text.trim() : "";

      if (text.startsWith("create ")) {
        const taskTitle = text.replace("create ", "").trim();
        if (!taskTitle) {
          return await respond(
            "⚠️ Please enter a title. Syntax: `/kaneo create [Task name]`",
          );
        }

        const projects = await getKaneoProjects();
        if (projects.length === 0) {
          return await respond("❌ No projects found for you on Kaneo.");
        }
        const projectId = projects[0].id;

        const kaneoUrl = env.KANEO_API_URL;
        const response = await fetch(`${kaneoUrl}/api/task/${projectId}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
          },
          body: JSON.stringify({
            title: taskTitle,
            description: "",
            status: "to-do",
            priority: "low",
          }),
        });

        if (!response.ok)
          throw new Error(`Kaneo API error: ${response.status}`);
        return await respond(
          `✅ Task *"${taskTitle}"* has been successfully created on Kaneo!`,
        );
      }

      await respond({
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: "👋 *Hello! This is the Kaneo Task Manager dashboard.* What would you like to do today?",
            },
          },
          {
            type: "actions",
            elements: [
              {
                type: "button",
                text: {
                  type: "plain_text",
                  text: "➕ Create New Task",
                  emoji: true,
                },
                style: "primary",
                action_id: "open_create_task_modal",
              },
              {
                type: "button",
                text: {
                  type: "plain_text",
                  text: "❓ Help",
                  emoji: true,
                },
                action_id: "help_btn",
              },
            ],
          },
        ],
      });
    } catch (error) {
      const err = error as Error;
      log.error("Error handling /kaneo command", err);
      await respond(`❌ System error: ${err.message}`);
    }
  });
}
