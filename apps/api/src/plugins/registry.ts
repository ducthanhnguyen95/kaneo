import { and, eq } from "drizzle-orm";
import db from "../database";
import { integrationTable } from "../database/schema";
import { subscribeToEvent } from "../events";
import type {
  IntegrationPlugin,
  PluginContext,
  TaskAssigneeChangedEvent,
  TaskAttachmentAddedEvent,
  TaskCommentCreatedEvent,
  TaskCreatedEvent,
  TaskDescriptionChangedEvent,
  TaskDueDateChangedEvent,
  TaskEstimatedTimeChangedEvent,
  TaskLabelChangedEvent,
  TaskPriorityChangedEvent,
  TaskStartDateChangedEvent,
  TaskStatusChangedEvent,
  TaskTitleChangedEvent,
} from "./types";

type LabelEventPayload = {
  label: { name?: string };
  taskId: string;
  userId?: string | null;
  projectId: string;
};

const plugins = new Map<string, IntegrationPlugin>();
let eventSubscriptionsInitialized = false;

export function registerPlugin(plugin: IntegrationPlugin): void {
  if (plugins.has(plugin.type)) {
    throw new Error(`Plugin ${plugin.type} already registered`);
  }
  plugins.set(plugin.type, plugin);
  console.log(`✓ Registered plugin: ${plugin.name}`);
}

export function initializeEventSubscriptions(): void {
  if (eventSubscriptionsInitialized) {
    return;
  }

  subscribeToEvent<{
    taskId: string;
    userId: string;
    currentUserId: string;
    title: string;
    description: string;
    priority: string;
    status: string;
    number: number;
    projectId: string;
    startDate: Date | null;
    dueDate: Date | null;
  }>("task.created", async (data) => {
    await broadcastTaskCreated({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      creatorUserId: data.currentUserId,
      title: data.title,
      description: data.description,
      priority: data.priority,
      status: data.status,
      number: data.number,
      startDate: data.startDate,
      dueDate: data.dueDate,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    oldStatus: string;
    newStatus: string;
    title: string;
    projectId: string;
  }>("task.status_changed", async (data) => {
    await broadcastTaskStatusChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      oldStatus: data.oldStatus,
      newStatus: data.newStatus,
      title: data.title,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    oldPriority: string;
    newPriority: string;
    title: string;
    projectId: string;
  }>("task.priority_changed", async (data) => {
    await broadcastTaskPriorityChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      oldPriority: data.oldPriority,
      newPriority: data.newPriority,
      title: data.title,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    oldTitle: string;
    newTitle: string;
    projectId: string;
  }>("task.title_changed", async (data) => {
    await broadcastTaskTitleChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      oldTitle: data.oldTitle,
      newTitle: data.newTitle,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    oldDescription: string | null;
    newDescription: string | null;
    projectId: string;
  }>("task.description_changed", async (data) => {
    await broadcastTaskDescriptionChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      oldDescription: data.oldDescription,
      newDescription: data.newDescription,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string;
    comment: string;
    content: string;
    id?: string;
    projectId: string;
  }>("task.comment_created", async (data) => {
    await broadcastTaskCommentCreated({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      comment: data.comment,
      content: data.content,
      commentId: data.id,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    newAssigneeId?: string | null;
    title: string;
    projectId: string;
  }>("task.assignee_changed", async (data) => {
    await broadcastTaskAssigneeChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      newAssigneeId: data.newAssigneeId ?? null,
      title: data.title,
    });
  });

  // Unassigning a task clears the Jira assignee, so it maps to the same hook
  // with a null assignee id.
  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    title: string;
    projectId: string;
  }>("task.unassigned", async (data) => {
    await broadcastTaskAssigneeChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      newAssigneeId: null,
      title: data.title,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    oldDueDate: Date | null;
    newDueDate: Date | null;
    title: string;
    projectId: string;
  }>("task.due_date_changed", async (data) => {
    await broadcastTaskDueDateChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      oldDueDate: data.oldDueDate,
      newDueDate: data.newDueDate,
      title: data.title,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    oldStartDate: Date | null;
    newStartDate: Date | null;
    title: string;
    projectId: string;
  }>("task.start_date_changed", async (data) => {
    await broadcastTaskStartDateChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      oldStartDate: data.oldStartDate,
      newStartDate: data.newStartDate,
      title: data.title,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    oldEstimatedTime: number | null;
    newEstimatedTime: number | null;
    projectId: string;
  }>("task.estimated_time_changed", async (data) => {
    await broadcastTaskEstimatedTimeChanged({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      oldEstimatedTime: data.oldEstimatedTime,
      newEstimatedTime: data.newEstimatedTime,
    });
  });

  subscribeToEvent<{
    taskId: string;
    userId: string | null;
    assetId: string;
    filename: string;
    projectId: string;
  }>("task.attachment_added", async (data) => {
    await broadcastTaskAttachmentAdded({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId,
      assetId: data.assetId,
      filename: data.filename,
    });
  });

  // A label attached to a task fires `label_assigned` (attach existing label /
  // bulk update) or `label_created` (the task-labels popover creates the label
  // straight onto the task). Both mean "this task now has this label", so route
  // them to the same Jira add. Detaching fires `label_unassigned` (explicit
  // detach) or `label_deleted` (popover remove); both map to a Jira remove.
  const onLabelAdded = async (data: LabelEventPayload) => {
    if (!data.label?.name) return;
    await broadcastTaskLabelAssigned({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId ?? null,
      labelName: data.label.name,
    });
  };

  const onLabelRemoved = async (data: LabelEventPayload) => {
    if (!data.label?.name) return;
    await broadcastTaskLabelUnassigned({
      taskId: data.taskId,
      projectId: data.projectId,
      userId: data.userId ?? null,
      labelName: data.label.name,
    });
  };

  subscribeToEvent<LabelEventPayload>("task.label_assigned", onLabelAdded);
  subscribeToEvent<LabelEventPayload>("task.label_created", onLabelAdded);
  subscribeToEvent<LabelEventPayload>("task.label_unassigned", onLabelRemoved);
  subscribeToEvent<LabelEventPayload>("task.label_deleted", onLabelRemoved);

  eventSubscriptionsInitialized = true;
  console.log("✓ Plugin event subscriptions initialized");
}

export function getPlugin(type: string): IntegrationPlugin | undefined {
  return plugins.get(type);
}

export function listPlugins(): IntegrationPlugin[] {
  return Array.from(plugins.values());
}

async function getActiveIntegrations(projectId: string) {
  return db.query.integrationTable.findMany({
    where: and(
      eq(integrationTable.projectId, projectId),
      eq(integrationTable.isActive, true),
    ),
    with: {
      project: true,
    },
  });
}

function createContext(integration: {
  id: string;
  projectId: string;
  config: string;
}): PluginContext {
  return {
    integrationId: integration.id,
    projectId: integration.projectId,
    config: JSON.parse(integration.config) as Record<string, unknown>,
  };
}

export async function broadcastTaskCreated(
  event: TaskCreatedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskCreated) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskCreated(event, context);
    } catch (error) {
      console.error(`Plugin ${plugin.type} error on task.created:`, error);
    }
  }
}

export async function broadcastTaskStatusChanged(
  event: TaskStatusChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskStatusChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskStatusChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.status_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskPriorityChanged(
  event: TaskPriorityChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskPriorityChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskPriorityChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.priority_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskTitleChanged(
  event: TaskTitleChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskTitleChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskTitleChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.title_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskDescriptionChanged(
  event: TaskDescriptionChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskDescriptionChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskDescriptionChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.description_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskCommentCreated(
  event: TaskCommentCreatedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskCommentCreated) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskCommentCreated(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.comment_created:`,
        error,
      );
    }
  }
}

export async function broadcastTaskAssigneeChanged(
  event: TaskAssigneeChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskAssigneeChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskAssigneeChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.assignee_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskDueDateChanged(
  event: TaskDueDateChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskDueDateChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskDueDateChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.due_date_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskStartDateChanged(
  event: TaskStartDateChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskStartDateChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskStartDateChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.start_date_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskEstimatedTimeChanged(
  event: TaskEstimatedTimeChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskEstimatedTimeChanged) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskEstimatedTimeChanged(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.estimated_time_changed:`,
        error,
      );
    }
  }
}

export async function broadcastTaskAttachmentAdded(
  event: TaskAttachmentAddedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskAttachmentAdded) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskAttachmentAdded(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.attachment_added:`,
        error,
      );
    }
  }
}

export async function broadcastTaskLabelAssigned(
  event: TaskLabelChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskLabelAssigned) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskLabelAssigned(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.label_assigned:`,
        error,
      );
    }
  }
}

export async function broadcastTaskLabelUnassigned(
  event: TaskLabelChangedEvent,
): Promise<void> {
  const integrations = await getActiveIntegrations(event.projectId);

  for (const integration of integrations) {
    const plugin = getPlugin(integration.type);
    if (!plugin?.onTaskLabelUnassigned) continue;

    const context = createContext(integration);

    try {
      await plugin.onTaskLabelUnassigned(event, context);
    } catch (error) {
      console.error(
        `Plugin ${plugin.type} error on task.label_unassigned:`,
        error,
      );
    }
  }
}
