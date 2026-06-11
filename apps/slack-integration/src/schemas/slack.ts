import { z } from "zod";

export const slackCreateTaskViewSchema = z.object({
  title: z.string().trim().min(1, "Task title cannot be empty"),
  projectId: z.string().min(1, "Project cannot be empty"),
  slackUserId: z.string().nullable().optional(),
});

export type SlackCreateTaskView = z.infer<typeof slackCreateTaskViewSchema>;

export function validateCreateTaskViewState(
  viewStateValues: any,
): SlackCreateTaskView {
  const title = viewStateValues?.task_title_block?.task_title_input?.value;
  const projectId =
    viewStateValues?.task_project_block?.task_project_input?.selected_option
      ?.value;
  const slackUserId =
    viewStateValues?.task_assignee_block?.task_assignee_input?.selected_user;

  return slackCreateTaskViewSchema.parse({
    title,
    projectId,
    slackUserId,
  });
}
