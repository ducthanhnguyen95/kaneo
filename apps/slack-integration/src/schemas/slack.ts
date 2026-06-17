import { z } from "zod";

export const slackCreateTaskViewSchema = z.object({
  workspaceId: z.string().min(1, "Workspace cannot be empty"),
  projectId: z.string().min(1, "Project cannot be empty"),
  title: z.string().trim().min(1, "Task title cannot be empty"),
  description: z.string().trim().optional().nullable(),
  type: z.string().optional().nullable(),
  priority: z.string().optional().nullable(),
  slackUserId: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  labelIds: z.array(z.string()).optional().nullable(),
});

export type SlackCreateTaskView = z.infer<typeof slackCreateTaskViewSchema>;

export function validateCreateTaskViewState(
  viewStateValues: any,
): SlackCreateTaskView {
  const workspaceId =
    viewStateValues?.workspace_block?.workspace_select?.selected_option?.value;

  let projectId: string | undefined;
  if (workspaceId) {
    const projectBlockKey = `project_block_${workspaceId}`;
    projectId =
      viewStateValues?.[projectBlockKey]?.project_select?.selected_option
        ?.value;
  }

  let labelIds: string[] | undefined;
  if (projectId) {
    const labelsBlockKey = `task_labels_block_${projectId}`;
    const rawLabelOptions =
      viewStateValues?.[labelsBlockKey]?.task_labels_select?.selected_options;
    labelIds = Array.isArray(rawLabelOptions)
      ? rawLabelOptions.map((opt: any) => opt.value)
      : undefined;
  }

  const title = viewStateValues?.task_title_block?.task_title_input?.value;
  const description =
    viewStateValues?.task_description_block?.task_description_input?.value;
  const type =
    viewStateValues?.task_type_block?.task_type_select?.selected_option?.value;
  const priority =
    viewStateValues?.task_priority_block?.task_priority_select?.selected_option
      ?.value;
  const slackUserId =
    viewStateValues?.task_assignee_block?.task_assignee_input?.selected_user;
  const startDate =
    viewStateValues?.task_dates_block?.task_start_date_input?.selected_date;
  const dueDate =
    viewStateValues?.task_dates_block?.task_due_date_input?.selected_date;

  return slackCreateTaskViewSchema.parse({
    workspaceId,
    projectId,
    title,
    description,
    type,
    priority,
    slackUserId,
    startDate,
    dueDate,
    labelIds,
  });
}
