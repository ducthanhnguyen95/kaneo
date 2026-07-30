export type PluginContext = {
  integrationId: string;
  projectId: string;
  config: Record<string, unknown>;
};

export type TaskCreatedEvent = {
  taskId: string;
  projectId: string;
  userId: string;
  // The user who created the task (the actor). Unlike `userId` (the assignee,
  // which is empty for unassigned tasks), this is always set. The Jira plugin
  // uses it to attribute the synced issue to the creator's credentials.
  creatorUserId?: string;
  title: string;
  description: string | null;
  priority: string | null;
  status: string;
  number: number;
  // Initial field values set at creation time. Used by the Jira plugin to sync
  // them to the freshly created issue (via follow-up outbox items), not just on
  // a later update.
  startDate?: Date | null;
  dueDate?: Date | null;
};

export type TaskStatusChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  // Canonical workflow status names, never workflow_status ids. Producers
  // resolve legacy slugs before publishing so every integration sees the same
  // stable contract during and after the migration.
  oldStatus: string;
  newStatus: string;
  title: string;
};

export type TaskPriorityChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  oldPriority: string;
  newPriority: string;
  title: string;
};

export type TaskTitleChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  oldTitle: string;
  newTitle: string;
};

export type TaskDescriptionChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  oldDescription: string | null;
  newDescription: string | null;
};

export type TaskCommentCreatedEvent = {
  taskId: string;
  projectId: string;
  userId: string;
  // Pre-formatted message used by chat plugins (e.g. `"Alice" commented: hi`).
  comment: string;
  // Raw comment body, synced verbatim to Jira (attributed to the actor's token).
  content: string;
  // Kaneo activity id of the comment; used to build a stable dedupe key.
  commentId?: string;
};

export type TaskAssigneeChangedEvent = {
  taskId: string;
  projectId: string;
  // The actor performing the change (used to resolve the syncing credential).
  userId: string | null;
  // The newly-assigned Kaneo user id, or null when the task is unassigned.
  newAssigneeId: string | null;
  title: string;
};

export type TaskDueDateChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  oldDueDate: Date | null;
  newDueDate: Date | null;
  title: string;
};

export type TaskStartDateChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  oldStartDate: Date | null;
  newStartDate: Date | null;
  title: string;
};

export type TaskEstimatedTimeChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  // Estimated time in minutes (Kaneo's unit), or null when cleared.
  oldEstimatedTime: number | null;
  newEstimatedTime: number | null;
};

export type TaskAttachmentAddedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  // Kaneo asset id of the newly uploaded attachment.
  assetId: string;
  filename: string;
};

// Fired when a label is attached to / detached from a task. The same shape is
// reused for both directions; the registry picks the right plugin hook.
export type TaskLabelChangedEvent = {
  taskId: string;
  projectId: string;
  userId: string | null;
  // The Kaneo label name being added or removed.
  labelName: string;
};

export type TaskEvent =
  | TaskCreatedEvent
  | TaskStatusChangedEvent
  | TaskPriorityChangedEvent
  | TaskTitleChangedEvent
  | TaskDescriptionChangedEvent
  | TaskCommentCreatedEvent
  | TaskAssigneeChangedEvent
  | TaskDueDateChangedEvent
  | TaskStartDateChangedEvent
  | TaskEstimatedTimeChangedEvent
  | TaskAttachmentAddedEvent
  | TaskLabelChangedEvent;

export type ExternalMetadata = {
  type: "issue" | "pull_request" | "branch";
  id: string;
  externalId: string;
  title: string | null;
  url: string;
  status: string;
  metadata: Record<string, unknown>;
};

export type TaskEventHandler<T extends TaskEvent = TaskEvent> = (
  event: T,
  context: PluginContext,
) => Promise<void>;

export type WebhookHandler = (
  payload: unknown,
  headers: Record<string, string>,
) => Promise<void>;

export type MetadataProvider = (
  taskId: string,
  context: PluginContext,
) => Promise<ExternalMetadata[]>;

export type ConfigValidator = (
  config: unknown,
) => Promise<{ valid: boolean; errors?: string[] }>;

export type IntegrationPlugin = {
  type: string;
  name: string;

  onTaskCreated?: TaskEventHandler<TaskCreatedEvent>;
  onTaskStatusChanged?: TaskEventHandler<TaskStatusChangedEvent>;
  onTaskPriorityChanged?: TaskEventHandler<TaskPriorityChangedEvent>;
  onTaskTitleChanged?: TaskEventHandler<TaskTitleChangedEvent>;
  onTaskDescriptionChanged?: TaskEventHandler<TaskDescriptionChangedEvent>;
  onTaskCommentCreated?: TaskEventHandler<TaskCommentCreatedEvent>;
  onTaskAssigneeChanged?: TaskEventHandler<TaskAssigneeChangedEvent>;
  onTaskDueDateChanged?: TaskEventHandler<TaskDueDateChangedEvent>;
  onTaskStartDateChanged?: TaskEventHandler<TaskStartDateChangedEvent>;
  onTaskEstimatedTimeChanged?: TaskEventHandler<TaskEstimatedTimeChangedEvent>;
  onTaskAttachmentAdded?: TaskEventHandler<TaskAttachmentAddedEvent>;
  onTaskLabelAssigned?: TaskEventHandler<TaskLabelChangedEvent>;
  onTaskLabelUnassigned?: TaskEventHandler<TaskLabelChangedEvent>;

  handleWebhook?: WebhookHandler;
  getTaskMetadata?: MetadataProvider;
  validateConfig: ConfigValidator;
};
