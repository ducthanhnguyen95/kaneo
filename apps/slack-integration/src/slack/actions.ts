import type { App } from "@slack/bolt";
import { getKaneoProjects } from "../services/kaneo";
import { log } from "../utils/logger";

export function registerActions(app: App): void {
  app.action("open_create_task_modal", async ({ ack, body, client }) => {
    await ack();
    try {
      const projects = await getKaneoProjects();
      const projectOptions = projects.map((proj) => ({
        text: {
          type: "plain_text" as const,
          text: proj.name.slice(0, 75),
        },
        value: proj.id,
      }));

      if (projectOptions.length === 0) {
        await client.chat.postMessage({
          channel: body.user.id,
          text: "⚠️ No projects found in your Kaneo workspace or the API key is not configured correctly.",
        });
        return;
      }

      await client.views.open({
        trigger_id: (body as any).trigger_id,
        view: {
          type: "modal",
          callback_id: "create_task_modal_submit",
          title: {
            type: "plain_text",
            text: "Kaneo - Create Task",
          },
          submit: {
            type: "plain_text",
            text: "Create Task",
          },
          close: {
            type: "plain_text",
            text: "Cancel",
          },
          blocks: [
            {
              type: "input",
              block_id: "task_title_block",
              element: {
                type: "plain_text_input",
                action_id: "task_title_input",
                placeholder: {
                  type: "plain_text",
                  text: "Enter task title...",
                },
              },
              label: {
                type: "plain_text",
                text: "Task Title",
              },
            },
            {
              type: "input",
              block_id: "task_project_block",
              element: {
                type: "static_select",
                action_id: "task_project_input",
                placeholder: {
                  type: "plain_text",
                  text: "Select project...",
                },
                options: projectOptions,
              },
              label: {
                type: "plain_text",
                text: "Project",
              },
            },
            {
              type: "input",
              block_id: "task_assignee_block",
              optional: true,
              element: {
                type: "users_select",
                action_id: "task_assignee_input",
                placeholder: {
                  type: "plain_text",
                  text: "Select assignee...",
                },
              },
              label: {
                type: "plain_text",
                text: "Assignee",
              },
            },
          ],
        },
      });
    } catch (error: any) {
      log.error("Error opening modal", error);
      if (error.message?.includes("expired_trigger_id")) {
        try {
          await client.chat.postMessage({
            channel: body.user.id,
            text: "⚠️ Unable to open the task creation interface because the Slack response expired (more than 3 seconds). Please click *Create New Task* again.",
          });
        } catch (postError: any) {
          log.error("Error sending expiration notification message", postError);
        }
      }
    }
  });

  app.action("help_btn", async ({ ack, respond }) => {
    await ack();
    await respond(
      "💡 *User Guide:* \n• Type `/kaneo` to open the control panel.\n• Type `/kaneo create [Task title]` to quickly create a task without the modal interface.",
    );
  });
}
