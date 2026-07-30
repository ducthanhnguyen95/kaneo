import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import db from "../../database";
import {
  externalLinkTable,
  labelTable,
  projectTable,
  taskTable,
  userTable,
  workflowStatusTable,
} from "../../database/schema";
import { normalizeStatusString, type TaskType } from "../validate-task-fields";

type GetTasksOptions = {
  assigneeId?: string;
  dueAfter?: string;
  dueBefore?: string;
  limit?: number;
  page?: number;
  priority?: string;
  sortBy?:
    | "createdAt"
    | "priority"
    | "dueDate"
    | "position"
    | "title"
    | "number";
  sortOrder?: "asc" | "desc";
  status?: string;
  types?: string;
  parentId?: string;
};

const priorityCaseExpr = sql<number>`CASE
  WHEN ${taskTable.priority} = 'urgent' THEN 4
  WHEN ${taskTable.priority} = 'high' THEN 3
  WHEN ${taskTable.priority} = 'medium' THEN 2
  WHEN ${taskTable.priority} = 'low' THEN 1
  ELSE 0
END`;

function buildOrderBy(
  sortBy: GetTasksOptions["sortBy"],
  sortOrder: GetTasksOptions["sortOrder"],
): SQL {
  const direction = sortOrder === "desc" ? desc : asc;

  switch (sortBy) {
    case "createdAt":
      return direction(taskTable.createdAt);
    case "priority":
      return direction(priorityCaseExpr);
    case "dueDate":
      return direction(taskTable.dueDate);
    case "title":
      return direction(taskTable.title);
    case "number":
      return direction(taskTable.number);
    default:
      return direction(taskTable.position);
  }
}

async function getTasks(projectId: string, options: GetTasksOptions = {}) {
  const project = await db.query.projectTable.findFirst({
    where: eq(projectTable.id, projectId),
  });

  if (!project) {
    throw new HTTPException(404, {
      message: "Project not found",
    });
  }

  const conditions = [
    eq(taskTable.projectId, projectId),
    eq(taskTable.isDeleted, false),
  ];

  if (options.status) {
    conditions.push(
      sql`LOWER(REGEXP_REPLACE(COALESCE(${workflowStatusTable.name}, ${taskTable.status}), '[-_\s]+', '', 'g')) = LOWER(REGEXP_REPLACE(${options.status}, '[-_\s]+', '', 'g'))`,
    );
  }

  if (options.priority) {
    conditions.push(eq(taskTable.priority, options.priority));
  }

  if (options.assigneeId) {
    conditions.push(eq(taskTable.userId, options.assigneeId));
  }

  if (options.dueBefore) {
    conditions.push(lte(taskTable.dueDate, new Date(options.dueBefore)));
  }

  if (options.dueAfter) {
    conditions.push(gte(taskTable.dueDate, new Date(options.dueAfter)));
  }

  if (options.types) {
    const typeList = options.types.split(",").map((t) => t.trim());
    conditions.push(inArray(taskTable.type, typeList));
  } else {
    // Mặc định: ẩn epic khỏi Kanban/List view (hiển thị story, task, bug...)
    conditions.push(notInArray(taskTable.type, ["epic"]));
  }

  if (options.parentId !== undefined) {
    if (options.parentId === "null") {
      conditions.push(isNull(taskTable.parentId));
    } else {
      conditions.push(eq(taskTable.parentId, options.parentId));
    }
  }

  const whereClause = and(...conditions);
  const usePagination = options.page != null || options.limit != null;
  const page = options.page && options.page > 0 ? options.page : 1;
  const pageSize =
    options.limit && options.limit > 0 ? Math.min(options.limit, 100) : 50;
  const offset = (page - 1) * pageSize;

  const orderByClause = buildOrderBy(
    options.sortBy ?? "position",
    options.sortOrder ?? "asc",
  );

  const [taskCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(taskTable)
    .leftJoin(
      workflowStatusTable,
      eq(taskTable.statusId, workflowStatusTable.id),
    )
    .where(whereClause);

  const total = Number(taskCount?.count ?? 0);

  const taskSelection = {
    id: taskTable.id,
    title: taskTable.title,
    number: taskTable.number,
    description: taskTable.description,
    status:
      sql<string>`COALESCE(${workflowStatusTable.name}, ${taskTable.status})`.as(
        "status",
      ),
    statusId: taskTable.statusId,
    priority: taskTable.priority,
    startDate: taskTable.startDate,
    dueDate: taskTable.dueDate,
    position: taskTable.position,
    createdAt: taskTable.createdAt,
    userId: taskTable.userId,
    assigneeName: userTable.name,
    assigneeId: userTable.id,
    assigneeImage: userTable.image,
    projectId: taskTable.projectId,
    type: taskTable.type,
    parentId: taskTable.parentId,
    sprintId: taskTable.sprintId,
  };

  const query = db
    .select(taskSelection)
    .from(taskTable)
    .leftJoin(userTable, eq(taskTable.userId, userTable.id))
    .leftJoin(projectTable, eq(taskTable.projectId, projectTable.id))
    .leftJoin(
      workflowStatusTable,
      eq(taskTable.statusId, workflowStatusTable.id),
    )
    .where(whereClause)
    .orderBy(orderByClause);

  const paginatedTasks = usePagination
    ? await query.limit(pageSize).offset(offset)
    : await query;

  const taskIds = paginatedTasks.map((task) => task.id);
  const parentIds = Array.from(
    new Set(
      paginatedTasks
        .map((task) => task.parentId)
        .filter((parentId): parentId is string => parentId !== null),
    ),
  );

  const parentsData =
    parentIds.length > 0
      ? await db
          .select({
            id: taskTable.id,
            title: taskTable.title,
            type: taskTable.type,
            number: taskTable.number,
          })
          .from(taskTable)
          .where(
            and(
              inArray(taskTable.id, parentIds),
              eq(taskTable.isDeleted, false),
            ),
          )
      : [];

  const parentById = new Map(
    parentsData.map((parent) => [
      parent.id,
      { ...parent, type: parent.type as TaskType },
    ]),
  );

  const labelsData =
    taskIds.length > 0
      ? await db
          .select({
            id: labelTable.id,
            name: labelTable.name,
            color: labelTable.color,
            taskId: labelTable.taskId,
          })
          .from(labelTable)
          .where(inArray(labelTable.taskId, taskIds))
      : [];

  const externalLinksData =
    taskIds.length > 0
      ? await db
          .select()
          .from(externalLinkTable)
          .where(inArray(externalLinkTable.taskId, taskIds))
      : [];

  const taskLabelsMap = new Map<
    string,
    Array<{ id: string; name: string; color: string }>
  >();
  for (const label of labelsData) {
    if (label.taskId) {
      if (!taskLabelsMap.has(label.taskId)) {
        taskLabelsMap.set(label.taskId, []);
      }
      taskLabelsMap.get(label.taskId)?.push({
        id: label.id,
        name: label.name,
        color: label.color,
      });
    }
  }

  const taskExternalLinksMap = new Map<
    string,
    Array<{
      id: string;
      taskId: string;
      integrationId: string;
      resourceType: string;
      externalId: string;
      url: string;
      title: string | null;
      metadata: Record<string, unknown> | null;
    }>
  >();
  for (const externalLink of externalLinksData) {
    if (!taskExternalLinksMap.has(externalLink.taskId)) {
      taskExternalLinksMap.set(externalLink.taskId, []);
    }
    taskExternalLinksMap.get(externalLink.taskId)?.push({
      ...externalLink,
      metadata: externalLink.metadata
        ? JSON.parse(externalLink.metadata)
        : null,
    });
  }

  let projectStatuses = [];
  if (project.applyWorkflowScheme) {
    projectStatuses = await db
      .select()
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "workspace"),
          eq(workflowStatusTable.workspaceId, project.workspaceId),
        ),
      );
  } else {
    projectStatuses = await db
      .select()
      .from(workflowStatusTable)
      .where(
        and(
          eq(workflowStatusTable.scope, "project"),
          eq(workflowStatusTable.projectId, projectId),
        ),
      );
  }

  const getCategoryGroup = (
    category: string,
  ): "todo" | "in_progress" | "done" => {
    const norm = category
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, "");
    if (
      norm === "todo" ||
      norm === "backlog" ||
      norm === "planned" ||
      norm === "to_do"
    ) {
      return "todo";
    }
    if (
      norm === "done" ||
      norm === "completed" ||
      norm === "resolved" ||
      norm === "closed" ||
      norm === "finished" ||
      norm === "archived"
    ) {
      return "done";
    }
    return "in_progress";
  };

  const enrichTask = (task: (typeof paginatedTasks)[number]) => ({
    ...task,
    type: task.type as TaskType,
    parent: task.parentId ? (parentById.get(task.parentId) ?? null) : null,
    labels: taskLabelsMap.get(task.id) || [],
    externalLinks: taskExternalLinksMap.get(task.id) || [],
  });

  const normalizeName = (name: string) =>
    name.trim().toLowerCase().replace(/\s+/g, " ");

  const statusGroups = new Map<
    string,
    {
      name: string;
      category: string;
      ids: string[];
    }
  >();

  for (const st of projectStatuses) {
    const normName = normalizeName(st.name);
    if (!statusGroups.has(normName)) {
      statusGroups.set(normName, {
        name: st.name,
        category: st.category,
        ids: [],
      });
    }
    const group = statusGroups.get(normName);
    if (group) {
      group.ids.push(st.id);
    }
  }

  const uniqueStatuses = Array.from(statusGroups.values());

  // Identify task statuses, sort them by position
  const taskStatuses = projectStatuses
    .filter((st) => st.type === "task")
    .sort((a, b) => a.position - b.position);

  // Initial baseline list of unique normalized status names
  const L: string[] = [];
  const seenBaseline = new Set<string>();
  for (const st of taskStatuses) {
    const norm = normalizeName(st.name);
    if (!seenBaseline.has(norm)) {
      seenBaseline.add(norm);
      L.push(norm);
    }
  }

  // Get all other issue types represented in the project
  const otherTypes = Array.from(new Set(projectStatuses.map((st) => st.type)))
    .filter((t) => t !== "task")
    .sort(); // Stable sorting for issue types

  for (const t of otherTypes) {
    const tStatuses = projectStatuses
      .filter((st) => st.type === t)
      .sort((a, b) => a.position - b.position);

    for (let i = 0; i < tStatuses.length; i++) {
      const s = tStatuses[i];
      if (!s) continue;
      const sName = normalizeName(s.name);

      const lIndex = L.indexOf(sName);
      if (lIndex !== -1) {
        // Already in baseline list, skip
        continue;
      }

      // 1. Look for predecessor in T that is in L
      let predIndexInL = -1;
      let pNewCount = 0;
      for (let j = i - 1; j >= 0; j--) {
        const p = tStatuses[j];
        if (!p) continue;
        const pName = normalizeName(p.name);
        const pIdx = L.indexOf(pName);
        if (pIdx !== -1) {
          predIndexInL = pIdx;
          break;
        }
        pNewCount++;
      }

      if (predIndexInL !== -1) {
        // Insert at predIndexInL + pNewCount + 1
        L.splice(predIndexInL + pNewCount + 1, 0, sName);
        continue;
      }

      // 2. Look for successor in T that is in L
      let succIndexInL = -1;
      let sNewCount = 0;
      for (let j = i + 1; j < tStatuses.length; j++) {
        const q = tStatuses[j];
        if (!q) continue;
        const qName = normalizeName(q.name);
        const qIdx = L.indexOf(qName);
        if (qIdx !== -1) {
          succIndexInL = qIdx;
          break;
        }
        sNewCount++;
      }

      if (succIndexInL !== -1) {
        // Insert at max(0, succIndexInL - sNewCount)
        const insertIdx = Math.max(0, succIndexInL - sNewCount);
        L.splice(insertIdx, 0, sName);
        continue;
      }

      // 3. Fallback: append to end
      L.push(sName);
    }
  }

  // Sort uniqueStatuses strictly by index in relative list L
  uniqueStatuses.sort((a, b) => {
    const idxA = L.indexOf(normalizeName(a.name));
    const idxB = L.indexOf(normalizeName(b.name));
    return idxA - idxB;
  });

  const columns = uniqueStatuses.map((st) => ({
    id: st.name,
    slug: st.name,
    name: st.name,
    isFinal: getCategoryGroup(st.category) === "done",
    tasks: paginatedTasks
      .filter(
        (task) =>
          (task.statusId && st.ids.includes(task.statusId)) ||
          normalizeStatusString(task.status) === normalizeStatusString(st.name),
      )
      .map(enrichTask),
  }));

  const archivedTasks = paginatedTasks
    .filter((task) => task.status === "archived")
    .map(enrichTask);

  const plannedTasks = paginatedTasks
    .filter((task) => task.status === "planned")
    .map(enrichTask);

  return {
    data: {
      id: project.id,
      name: project.name,
      slug: project.slug,
      icon: project.icon,
      description: project.description,
      isPublic: project.isPublic,
      workspaceId: project.workspaceId,
      columns,
      archivedTasks,
      plannedTasks,
    },
    pagination: usePagination
      ? {
          total,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        }
      : {
          total,
          page: 1,
          pageSize: total,
          totalPages: 1,
        },
  };
}

export default getTasks;
