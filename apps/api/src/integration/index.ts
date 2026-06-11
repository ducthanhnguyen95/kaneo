import { and, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import {
  projectTable,
  userTable,
  workspaceUserTable,
} from "../database/schema";

const integration = new Hono<{
  Variables: {
    userId: string;
  };
}>()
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
    async (c) => {
      const userId = c.get("userId");
      if (!userId) {
        return c.json({ error: "Unauthorized" }, 401);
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

      // 2. Fetch projects in these workspaces
      const projects = await db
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
        );

      return c.json(projects);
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

      // 1. Get workspace IDs where user is a member
      const userWorkspaces = await db
        .select({ workspaceId: workspaceUserTable.workspaceId })
        .from(workspaceUserTable)
        .where(eq(workspaceUserTable.userId, userId));

      const workspaceIds = userWorkspaces.map((w) => w.workspaceId);
      if (workspaceIds.length === 0) {
        return c.json({ valid: false });
      }

      // 2. Query project in those workspaces
      const projects = await db
        .select({ id: projectTable.id })
        .from(projectTable)
        .where(
          and(
            eq(projectTable.id, projectId),
            inArray(projectTable.workspaceId, workspaceIds),
            isNull(projectTable.archivedAt),
          ),
        );

      return c.json({ valid: projects.length > 0 });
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
