import { z } from "zod";

export const kaneoWebhookSchema = z
  .object({
    event_type: z.string().optional(),
    event: z.string().optional(),
    task_id: z.union([z.string(), z.number()]).optional(),
    taskId: z.union([z.string(), z.number()]).optional(),
    task_name: z.string().optional(),
    taskName: z.string().optional(),
    task_url: z.string().optional(),
    taskUrl: z.string().optional(),
    assignee_email: z.string().optional(),
    assigneeEmail: z.string().optional(),
    assigneeName: z.string().nullable().optional(),
    project_name: z.string().optional(),
    project_slug: z.string().optional(),
    task_number: z.union([z.string(), z.number()]).nullable().optional(),
    status: z.string().optional(),
    priority: z.string().optional(),
    start_date: z.string().nullable().optional(),
    due_date: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    type: z.string().optional(),
    labels: z.array(z.string()).optional(),
    task: z
      .object({
        event: z.string().optional(),
        id: z.union([z.string(), z.number()]).optional(),
        task_id: z.union([z.string(), z.number()]).optional(),
        title: z.string().optional(),
        task_name: z.string().optional(),
        url: z.string().optional(),
        task_url: z.string().optional(),
        assignee_email: z.string().optional(),
        assigneeEmail: z.string().optional(),
        assigneeName: z.string().nullable().optional(),
        project_name: z.string().optional(),
        project_slug: z.string().optional(),
        task_number: z.union([z.string(), z.number()]).nullable().optional(),
        status: z.string().optional(),
        priority: z.string().optional(),
        start_date: z.string().nullable().optional(),
        due_date: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        type: z.string().optional(),
        labels: z.array(z.string()).optional(),
      })
      .optional(),
  })
  .refine(
    (data) => {
      const taskId =
        data.task_id || data.taskId || data.task?.id || data.task?.task_id;
      const taskName =
        data.task_name ||
        data.taskName ||
        data.task?.title ||
        data.task?.task_name;
      const taskUrl =
        data.task_url || data.taskUrl || data.task?.url || data.task?.task_url;

      return !!(taskId && taskName && taskUrl);
    },
    {
      message:
        "Missing required task properties (task_id, task_name, task_url)",
    },
  );

export type KaneoWebhookPayload = z.infer<typeof kaneoWebhookSchema>;

export function normalizeWebhookPayload(data: KaneoWebhookPayload) {
  const event_type = data.event_type || data.event || data.task?.event;
  const task_id =
    data.task_id || data.taskId || data.task?.id || data.task?.task_id;
  const task_name =
    data.task_name || data.taskName || data.task?.title || data.task?.task_name;
  const task_url =
    data.task_url || data.taskUrl || data.task?.url || data.task?.task_url;
  const assignee_email =
    data.assigneeEmail ||
    data.assignee_email ||
    data.task?.assigneeEmail ||
    data.task?.assignee_email;
  const assignee_name =
    data.assigneeName || data.task?.assigneeName || "Unassigned";

  const project_name =
    data.project_name || data.task?.project_name || "Product Design";
  const project_slug = data.project_slug || data.task?.project_slug || "PD";
  const task_number = data.task_number || data.task?.task_number || "";
  const status = data.status || data.task?.status || "to-do";
  const priority = data.priority || data.task?.priority || "no-priority";
  const start_date = data.start_date || data.task?.start_date || null;
  const due_date = data.due_date || data.task?.due_date || null;
  const description = data.description || data.task?.description || "";
  const type = data.type || data.task?.type || "task";
  const labels = data.labels || data.task?.labels || [];

  return {
    event_type,
    task_id: String(task_id),
    task_name: String(task_name),
    task_url: String(task_url),
    assignee_email: assignee_email ? String(assignee_email).trim() : null,
    assignee_name,
    project_name,
    project_slug,
    task_number: String(task_number),
    status,
    priority,
    start_date,
    due_date,
    description,
    type,
    labels,
  };
}
