import type { App } from "@slack/bolt";
import { env } from "../config/env";
import { validateCreateTaskViewState } from "../schemas/slack";
import { getKaneoUserByEmail, validateKaneoProject } from "../services/kaneo";
import { log } from "../utils/logger";

export function registerViews(app: App): void {
  app.view("create_task_modal_submit", async ({ ack, body, view, client }) => {
    await ack();

    const userSlackId = body.user.id;

    try {
      const { title, projectId, slackUserId } = validateCreateTaskViewState(
        view.state.values,
      );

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
          title: title,
          description: "",
          status: "to-do",
          priority: "low",
          userId: kaneoUserId,
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Kaneo API returned an error: ${errText}`);
      }

      await client.chat.postMessage({
        channel: userSlackId,
        text: `✅ Task *"${title}"* has been successfully created on Kaneo!`,
      });
    } catch (error: any) {
      log.error("Error creating task via modal", error);
      await client.chat.postMessage({
        channel: userSlackId,
        text: `❌ Error creating task: ${error.message}`,
      });
    }
  });
}
