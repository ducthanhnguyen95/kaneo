import { HTTPException } from "hono/http-exception";
import getTasks from "../../task/controllers/get-tasks";

function toPublicExternalLink(
  link: {
    id: string;
    taskId: string;
    resourceType: string;
    externalId: string;
    url: string;
    title: string | null;
    metadata: Record<string, unknown> | null;
  },
  taskId: string,
) {
  const metadata = link.metadata;

  return {
    id: link.id,
    taskId,
    // Keep the public UI's stable response shape without exposing the private
    // integration record identifier.
    integrationId: "",
    resourceType: link.resourceType,
    externalId: link.externalId,
    url: link.url,
    title: link.title,
    metadata: metadata
      ? {
          merged:
            typeof metadata.merged === "boolean" ? metadata.merged : undefined,
          draft:
            typeof metadata.draft === "boolean" ? metadata.draft : undefined,
          state:
            typeof metadata.state === "string" ? metadata.state : undefined,
        }
      : null,
  };
}

export async function getPublicProject(id: string) {
  const result = await getTasks(id);

  if (!result.data) {
    throw new HTTPException(404, {
      message: "Project not found",
    });
  }

  if (!result.data.isPublic) {
    throw new HTTPException(403, {
      message: "Project is not public",
    });
  }

  const project = result.data;
  type InternalTask = (typeof project.columns)[number]["tasks"][number];

  const toPublicTask = (task: InternalTask) => ({
    id: task.id,
    title: task.title,
    number: task.number,
    description: task.description,
    status: task.status,
    priority: task.priority,
    startDate: task.startDate,
    dueDate: task.dueDate,
    position: task.position,
    createdAt: task.createdAt,
    // Public cards intentionally show the assignee's display identity, but
    // never expose the underlying account identifier.
    userId: null,
    assigneeId: null,
    assigneeName: task.assigneeName,
    assigneeImage: task.assigneeImage,
    projectId: project.id,
    type: task.type,
    parentId: null,
    sprintId: null,
    labels: task.labels.map((label) => ({
      id: label.id,
      name: label.name,
      color: label.color,
    })),
    externalLinks: task.externalLinks.map((link) =>
      toPublicExternalLink(link, task.id),
    ),
  });

  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    icon: project.icon,
    description: project.description,
    isPublic: true,
    workspaceId: project.workspaceId,
    columns: project.columns.map((column) => ({
      id: column.id,
      slug: column.slug,
      name: column.name,
      isFinal: column.isFinal,
      tasks: column.tasks.map(toPublicTask),
    })),
    // Public board/list views never expose archived or not-yet-started work.
    archivedTasks: [],
    plannedTasks: [],
  };
}
