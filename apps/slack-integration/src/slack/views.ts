import type { App } from "@slack/bolt";
import { env } from "../config/env";
import { validateCreateTaskViewState } from "../schemas/slack";
import { getKaneoUserByEmail, validateKaneoProject } from "../services/kaneo";
import { log } from "../utils/logger";

export function registerViews(app: App): void {
  app.view("create_task_modal_submit", async ({ ack, body, view, client }) => {
    const startDate =
      view.state.values?.task_dates_block?.task_start_date_input?.selected_date;
    const dueDate =
      view.state.values?.task_dates_block?.task_due_date_input?.selected_date;

    if (startDate && dueDate && startDate > dueDate) {
      await ack({
        response_action: "errors",
        errors: {
          task_dates_block: "Due date must be on or after the start date",
        },
      });
      return;
    }

    await ack();

    const userSlackId = body.user.id;
    let targetChannel = userSlackId;

    try {
      if (view.private_metadata) {
        const metadata = JSON.parse(view.private_metadata);
        if (metadata.channel_id) {
          targetChannel = metadata.channel_id;
        }
      }
    } catch (err) {
      log.error("Failed to parse private_metadata", err);
    }

    try {
      const {
        title,
        projectId,
        slackUserId,
        description,
        type,
        priority,
        startDate,
        dueDate,
        labelIds,
      } = validateCreateTaskViewState(view.state.values);

      const isProjectValid = await validateKaneoProject(projectId);
      if (!isProjectValid) {
        throw new Error(
          "The selected project does not exist or is not accessible on Kaneo.",
        );
      }

      let kaneoUserId: string | undefined;

      if (slackUserId) {
        const slackUserRes = await client.users.info({ user: slackUserId });
        if (!slackUserRes.ok || !slackUserRes.user?.profile) {
          throw new Error(
            "Unable to retrieve Slack profile information for the selected user.",
          );
        }

        const assigneeEmail = slackUserRes.user.profile.email;
        if (!assigneeEmail) {
          throw new Error(
            "The selected assignee does not have an email configured on Slack.",
          );
        }

        const kaneoUser = await getKaneoUserByEmail(assigneeEmail);
        if (!kaneoUser) {
          throw new Error(
            `The selected assignee (email: ${assigneeEmail}) does not exist on Kaneo.`,
          );
        }

        kaneoUserId = kaneoUser.id;
      }

      const kaneoUrl = env.KANEO_API_URL;
      const response = await fetch(`${kaneoUrl}/api/task/${projectId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.KANEO_API_KEY || ""}`,
        },
        body: JSON.stringify({
          title,
          description: description || "",
          status: "to-do",
          priority: priority || undefined,
          userId: kaneoUserId || undefined,
          type: type || undefined,
          startDate: startDate || undefined,
          dueDate: dueDate || undefined,
          labelIds: labelIds || [],
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Kaneo API returned an error: ${errText}`);
      }

      await client.chat.postMessage({
        channel: targetChannel,
        text: `✅ Task *"${title}"* has been successfully created on Kaneo!`,
      });
    } catch (error: any) {
      log.error("Error creating task via modal", error);
      await client.chat.postMessage({
        channel: targetChannel,
        text: `❌ Error creating task: ${error.message}`,
      });
    }
  });
}
