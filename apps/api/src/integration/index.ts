import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import {
  columnTable,
  labelTable,
  projectMemberTable,
  projectTable,
  userTable,
  workspaceTable,
  workspaceUserTable,
} from "../database/schema";
import { requireProjectAccess } from "../utils/project-access";

const integration = new Hono<{
  Variables: {
    userId: string;
    isSystemBot?: boolean;
  };
}>()
  .get(
    "/workspaces",
    describeRoute({
      operationId: "getIntegrationWorkspaces",
      tags: ["Integration"],
      description: "Get workspaces where the authenticated user is a member",
      responses: {
        200: {
          description: "List of workspaces",
          content: {
            "application/json": {
              schema: resolver(
                v.array(
                  v.object({
                    id: v.string(),
                    name: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }

      const workspaces = c.get("isSystemBot")
        ? await db
            .select({ id: workspaceTable.id, name: workspaceTable.name })
            .from(workspaceTable)
        : await db
            .select({ id: workspaceTable.id, name: workspaceTable.name })
            .from(workspaceTable)
            .innerJoin(
              workspaceUserTable,
              eq(workspaceUserTable.workspaceId, workspaceTable.id),
            )
            .where(eq(workspaceUserTable.userId, userId));

      return c.json(workspaces);
    },
  )
  .get(
    "/projects",
    describeRoute({
      operationId: "getIntegrationProjects",
      tags: ["Integration"],
      description:
        "Get active projects in workspaces where the authenticated user is a member",
      responses: {
        200: {
          description: "List of active projects",
          content: {
            "application/json": {
              schema: resolver(
                v.array(
                  v.object({
                    id: v.string(),
                    name: v.string(),
                    workspaceId: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    validator(
      "query",
      v.optional(
        v.object({
          workspaceId: v.optional(v.string()),
        }),
      ),
    ),
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }
      const { workspaceId } = c.req.valid("query") || {};

      if (c.get("isSystemBot")) {
        const projects = await db
          .select({
            id: projectTable.id,
            name: projectTable.name,
            workspaceId: projectTable.workspaceId,
          })
          .from(projectTable)
          .where(
            and(
              isNull(projectTable.archivedAt),
              workspaceId
                ? eq(projectTable.workspaceId, workspaceId)
                : undefined,
            ),
          );
        return c.json(projects);
      }

      // 1. Get workspace IDs where user is a member
      const userWorkspaces = await db
        .select({ workspaceId: workspaceUserTable.workspaceId })
        .from(workspaceUserTable)
        .where(eq(workspaceUserTable.userId, userId));

      const workspaceIds = userWorkspaces.map((w) => w.workspaceId);
      if (workspaceIds.length === 0) {
        return c.json([]);
      }

      // If workspaceId is specified, check if user is a member
      if (workspaceId && !workspaceIds.includes(workspaceId)) {
        return c.json({ error: "Forbidden" }, 403);
      }

      const activeWorkspaceIds = workspaceId ? [workspaceId] : workspaceIds;

      // 2. Fetch projects in these workspaces
      const projects = await db
        .select({
          id: projectTable.id,
          name: projectTable.name,
          workspaceId: projectTable.workspaceId,
        })
        .from(projectTable)
        .innerJoin(
          workspaceUserTable,
          and(
            eq(workspaceUserTable.workspaceId, projectTable.workspaceId),
            eq(workspaceUserTable.userId, userId),
          ),
        )
        .leftJoin(
          projectMemberTable,
          and(
            eq(projectMemberTable.projectId, projectTable.id),
            eq(projectMemberTable.userId, userId),
          ),
        )
        .where(
          and(
            inArray(projectTable.workspaceId, activeWorkspaceIds),
            isNull(projectTable.archivedAt),
            or(
              inArray(workspaceUserTable.role, ["owner", "admin"]),
              isNotNull(projectMemberTable.id),
            ),
          ),
        );

      return c.json(projects);
    },
  )
  .get(
    "/projects/grouped",
    describeRoute({
      operationId: "getIntegrationProjectsGrouped",
      tags: ["Integration"],
      description: "Get active projects grouped by workspace for the user",
      responses: {
        200: {
          description: "Projects grouped by workspace ID",
          content: {
            "application/json": {
              schema: resolver(
                v.record(
                  v.string(),
                  v.array(
                    v.object({
                      id: v.string(),
                      name: v.string(),
                      workspaceId: v.string(),
                    }),
                  ),
                ),
              ),
            },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }

      const isSystemBot = c.get("isSystemBot") === true;
      const userWorkspaces = isSystemBot
        ? await db
            .select({ workspaceId: workspaceTable.id })
            .from(workspaceTable)
        : await db
            .select({ workspaceId: workspaceUserTable.workspaceId })
            .from(workspaceUserTable)
            .where(eq(workspaceUserTable.userId, userId));

      const workspaceIds = userWorkspaces.map((w) => w.workspaceId);
      if (workspaceIds.length === 0) {
        return c.json({});
      }

      const projects = isSystemBot
        ? await db
            .select({
              id: projectTable.id,
              name: projectTable.name,
              workspaceId: projectTable.workspaceId,
            })
            .from(projectTable)
            .where(
              and(
                inArray(projectTable.workspaceId, workspaceIds),
                isNull(projectTable.archivedAt),
              ),
            )
        : await db
            .select({
              id: projectTable.id,
              name: projectTable.name,
              workspaceId: projectTable.workspaceId,
            })
            .from(projectTable)
            .innerJoin(
              workspaceUserTable,
              and(
                eq(workspaceUserTable.workspaceId, projectTable.workspaceId),
                eq(workspaceUserTable.userId, userId),
              ),
            )
            .leftJoin(
              projectMemberTable,
              and(
                eq(projectMemberTable.projectId, projectTable.id),
                eq(projectMemberTable.userId, userId),
              ),
            )
            .where(
              and(
                inArray(projectTable.workspaceId, workspaceIds),
                isNull(projectTable.archivedAt),
                or(
                  inArray(workspaceUserTable.role, ["owner", "admin"]),
                  isNotNull(projectMemberTable.id),
                ),
              ),
            );

      const grouped: Record<string, typeof projects> = {};
      for (const wId of workspaceIds) {
        grouped[wId] = [];
      }
      for (const proj of projects) {
        const workspaceProjects = grouped[proj.workspaceId] ?? [];
        workspaceProjects.push(proj);
        grouped[proj.workspaceId] = workspaceProjects;
      }

      return c.json(grouped);
    },
  )
  .get(
    "/labels/grouped",
    describeRoute({
      operationId: "getIntegrationLabelsGrouped",
      tags: ["Integration"],
      description: "Get workspace labels grouped by workspace for the user",
      responses: {
        200: {
          description: "Labels grouped by workspace ID",
          content: {
            "application/json": {
              schema: resolver(
                v.record(
                  v.string(),
                  v.array(
                    v.object({
                      id: v.string(),
                      name: v.string(),
                      color: v.string(),
                    }),
                  ),
                ),
              ),
            },
          },
        },
      },
    }),
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }

      const userWorkspaces = c.get("isSystemBot")
        ? await db
            .select({ workspaceId: workspaceTable.id })
            .from(workspaceTable)
        : await db
            .select({ workspaceId: workspaceUserTable.workspaceId })
            .from(workspaceUserTable)
            .where(eq(workspaceUserTable.userId, userId));

      const workspaceIds = userWorkspaces.map((w) => w.workspaceId);
      if (workspaceIds.length === 0) {
        return c.json({});
      }

      const labels = await db
        .select({
          id: labelTable.id,
          name: labelTable.name,
          color: labelTable.color,
          workspaceId: labelTable.workspaceId,
        })
        .from(labelTable)
        .where(
          and(
            inArray(labelTable.workspaceId, workspaceIds),
            isNull(labelTable.taskId),
          ),
        );

      const grouped: Record<
        string,
        { id: string; name: string; color: string }[]
      > = {};
      for (const wId of workspaceIds) {
        grouped[wId] = [];
      }
      for (const label of labels) {
        if (label.workspaceId) {
          const workspaceLabels = grouped[label.workspaceId] ?? [];
          workspaceLabels.push({
            id: label.id,
            name: label.name,
            color: label.color,
          });
          grouped[label.workspaceId] = workspaceLabels;
        }
      }

      return c.json(grouped);
    },
  )
  .get(
    "/workspaces/:workspaceId/labels",
    describeRoute({
      operationId: "getIntegrationWorkspaceLabels",
      tags: ["Integration"],
      description: "Get workspace-level labels",
      responses: {
        200: {
          description: "List of labels",
          content: {
            "application/json": {
              schema: resolver(
                v.array(
                  v.object({
                    id: v.string(),
                    name: v.string(),
                    color: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    validator("param", v.object({ workspaceId: v.string() })),
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }
      const { workspaceId } = c.req.valid("param");

      if (!c.get("isSystemBot")) {
        const [membership] = await db
          .select({ id: workspaceUserTable.id })
          .from(workspaceUserTable)
          .where(
            and(
              eq(workspaceUserTable.workspaceId, workspaceId),
              eq(workspaceUserTable.userId, userId),
            ),
          )
          .limit(1);

        if (!membership) {
          return c.json({ error: "Forbidden" }, 403);
        }
      }

      const labels = await db
        .select({
          id: labelTable.id,
          name: labelTable.name,
          color: labelTable.color,
        })
        .from(labelTable)
        .where(
          and(
            eq(labelTable.workspaceId, workspaceId),
            isNull(labelTable.taskId),
          ),
        );

      return c.json(labels);
    },
  )
  .get(
    "/projects/:projectId/labels",
    describeRoute({
      operationId: "getIntegrationProjectLabels",
      tags: ["Integration"],
      description: "Get labels for a project based on its workspace",
      responses: {
        200: {
          description: "List of labels",
          content: {
            "application/json": {
              schema: resolver(
                v.array(
                  v.object({
                    id: v.string(),
                    name: v.string(),
                    color: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }
      const { projectId } = c.req.valid("param");
      let workspaceId: string;
      if (c.get("isSystemBot")) {
        const [projectScope] = await db
          .select({ workspaceId: projectTable.workspaceId })
          .from(projectTable)
          .where(eq(projectTable.id, projectId))
          .limit(1);
        if (!projectScope) {
          return c.json({ error: "Project not found" }, 404);
        }
        workspaceId = projectScope.workspaceId;
      } else {
        workspaceId = (await requireProjectAccess(userId, projectId))
          .workspaceId;
      }

      const labels = await db
        .select({
          id: labelTable.id,
          name: labelTable.name,
          color: labelTable.color,
        })
        .from(labelTable)
        .where(
          and(
            eq(labelTable.workspaceId, workspaceId),
            isNull(labelTable.taskId),
          ),
        );

      return c.json(labels);
    },
  )
  .get(
    "/projects/:projectId/columns",
    describeRoute({
      operationId: "getIntegrationProjectColumns",
      tags: ["Integration"],
      description: "Get columns/statuses for a project",
      responses: {
        200: {
          description: "List of columns/statuses",
          content: {
            "application/json": {
              schema: resolver(
                v.array(
                  v.object({
                    slug: v.string(),
                    name: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }
      const { projectId } = c.req.valid("param");
      if (!c.get("isSystemBot")) {
        await requireProjectAccess(userId, projectId);
      }

      const columns = await db
        .select({
          slug: columnTable.slug,
          name: columnTable.name,
        })
        .from(columnTable)
        .where(eq(columnTable.projectId, projectId))
        .orderBy(asc(columnTable.position));

      // Append virtual statuses as friendly options
      const allStatuses = [
        ...columns,
        { slug: "planned", name: "Planned" },
        { slug: "archived", name: "Archived" },
      ];

      return c.json(allStatuses);
    },
  )
  .get(
    "/task-types",
    describeRoute({
      operationId: "getIntegrationTaskTypes",
      tags: ["Integration"],
      description: "Get all valid task types",
      responses: {
        200: {
          description: "List of task types",
          content: {
            "application/json": {
              schema: resolver(
                v.array(
                  v.object({
                    value: v.string(),
                    label: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    async (c) => {
      const types = [
        { value: "epic", label: "Epic" },
        { value: "story", label: "Story" },
        { value: "task", label: "Task" },
        { value: "subtask", label: "Subtask" },
        { value: "bug", label: "Bug" },
        { value: "change_request", label: "Change Request" },
        { value: "uat_bug", label: "UAT Bug" },
      ];
      return c.json(types);
    },
  )
  .get(
    "/priorities",
    describeRoute({
      operationId: "getIntegrationPriorities",
      tags: ["Integration"],
      description: "Get all valid task priorities",
      responses: {
        200: {
          description: "List of priorities",
          content: {
            "application/json": {
              schema: resolver(
                v.array(
                  v.object({
                    value: v.string(),
                    label: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    async (c) => {
      const priorities = [
        { value: "no-priority", label: "No Priority ⚪" },
        { value: "low", label: "Low 🟢" },
        { value: "medium", label: "Medium 🟡" },
        { value: "high", label: "High 🟠" },
        { value: "urgent", label: "Urgent 🔴" },
      ];
      return c.json(priorities);
    },
  )
  .get(
    "/projects/:projectId/validate",
    describeRoute({
      operationId: "validateIntegrationProject",
      tags: ["Integration"],
      description:
        "Validate if project exists and is accessible to the authenticated user",
      responses: {
        200: {
          description: "Validation result",
          content: {
            "application/json": {
              schema: resolver(
                v.object({
                  valid: v.boolean(),
                }),
              ),
            },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    async (c) => {
      const userId = c.get("userId");
      const { projectId } = c.req.valid("param");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
      }
      if (!c.get("isSystemBot")) {
        await requireProjectAccess(userId, projectId);
      }

      const [project] = await db
        .select({ archivedAt: projectTable.archivedAt })
        .from(projectTable)
        .where(eq(projectTable.id, projectId))
        .limit(1);

      return c.json({ valid: project?.archivedAt === null });
    },
  )
  .get(
    "/users/lookup",
    describeRoute({
      operationId: "lookupIntegrationUser",
      tags: ["Integration"],
      description: "Lookup a user by their email address",
      responses: {
        200: {
          description: "User details or null if not found",
          content: {
            "application/json": {
              schema: resolver(
                v.nullable(
                  v.object({
                    id: v.string(),
                    name: v.string(),
                    email: v.string(),
                  }),
                ),
              ),
            },
          },
        },
      },
    }),
    validator("query", v.object({ email: v.string() })),
    async (c) => {
      const { email } = c.req.valid("query");
      const normalizedEmail = email.toLowerCase().trim();

      const [user] = await db
        .select({
          id: userTable.id,
          name: userTable.name,
          email: userTable.email,
        })
        .from(userTable)
        .where(eq(userTable.email, normalizedEmail))
        .limit(1);

      if (!user) {
        return c.json(null);
      }

      return c.json(user);
    },
  );

export default integration;
