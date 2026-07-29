type TaskLabel = {
  id: string;
  name: string;
  color: string;
};

type TaskExternalLink = {
  id: string;
  taskId: string;
  integrationId: string;
  resourceType: string;
  externalId: string;
  url: string;
  title: string | null;
  metadata: Record<string, unknown> | null;
};

export const TASK_TYPES = [
  "epic",
  "story",
  "task",
  "subtask",
  "bug",
  "change_request",
  "uat_bug",
  "other",
] as const;

export type TaskType = (typeof TASK_TYPES)[number];

export type TaskAncestor = {
  id: string;
  title: string;
  type: TaskType;
  number: number | null;
};

type Task = {
  id: string;
  title: string;
  number: number | null;
  description: string | null;
  status: string;
  priority: string | null;
  startDate: string | null;
  dueDate: string | null;
  position: number | null;
  createdAt: string;
  updatedAt?: string;
  userId: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeImage?: string | null;
  reporterId?: string | null;
  reporter?: {
    id: string;
    name: string;
    email: string;
    image: string | null;
  } | null;
  projectId: string;
  columnId?: string | null;
  statusId?: string | null;
  sprintId?: string | null;
  sprintName?: string | null;
  labels?: TaskLabel[];
  externalLinks?: TaskExternalLink[];
  type: TaskType;
  parentId?: string | null;
  parent?: TaskAncestor | null;
  ancestorPath?: TaskAncestor[];
  estimatedTime?: number | null;
  progress?: number | null;
  warning?: string;
};

export default Task;
