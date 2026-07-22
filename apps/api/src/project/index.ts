import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import addProjectMembersCtrl from "../project-member/controllers/add-project-members";
import getAvailableProjectMembersCtrl from "../project-member/controllers/get-available-project-members";
import getProjectMembersCtrl from "../project-member/controllers/get-project-members";
import removeProjectMemberCtrl from "../project-member/controllers/remove-project-member";
import updateProjectMemberRoleCtrl from "../project-member/controllers/update-project-member-role";
import { projectSchema } from "../schemas";
import { PROJECT_ROLES, requireProjectAccess } from "../utils/project-access";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import archiveProjectCtrl from "./controllers/archive-project";
import createProjectCtrl from "./controllers/create-project";
import deleteProjectCtrl from "./controllers/delete-project";
import getProjectCtrl from "./controllers/get-project";
import getProjectsCtrl from "./controllers/get-projects";
import unarchiveProjectCtrl from "./controllers/unarchive-project";
import updateProjectCtrl from "./controllers/update-project";

const project = new Hono<{
  Variables: {
    userId: string;
    workspaceId: string;
  };
}>()
  .get(
    "/",
    describeRoute({
      operationId: "listProjects",
      tags: ["Projects"],
      description: "Get all projects in a workspace",
      responses: {
        200: {
          description: "List of projects with statistics",
          content: {
            "application/json": { schema: resolver(v.array(projectSchema)) },
          },
        },
      },
    }),
    validator(
      "query",
      v.object({
        workspaceId: v.string(),
        includeArchived: v.optional(v.string()),
      }),
    ),
    workspaceAccess.fromQuery(),
    async (c) => {
      const workspaceId = c.get("workspaceId");
      const userId = c.get("userId");
      const { includeArchived } = c.req.valid("query");
      const projects = await getProjectsCtrl(
        workspaceId,
        userId,
        includeArchived === "true",
      );
      return c.json(projects);
    },
  )
  .post(
    "/",
    describeRoute({
      operationId: "createProject",
      tags: ["Projects"],
      description: "Create a new project in a workspace",
      responses: {
        200: {
          description: "Project created successfully",
          content: {
            "application/json": { schema: resolver(projectSchema) },
          },
        },
      },
    }),
    validator(
      "json",
      v.object({
        name: v.string(),
        workspaceId: v.string(),
        icon: v.string(),
        slug: v.string(),
      }),
    ),
    workspaceAccess.fromBody(),
    async (c) => {
      const { name, icon, slug } = c.req.valid("json");
      const workspaceId = c.get("workspaceId");
      const userId = c.get("userId");
      const newProject = await createProjectCtrl(
        workspaceId,
        name,
        icon,
        slug,
        userId,
      );
      return c.json({
        ...newProject,
        projectRole: "pm" as const,
        canManage: true,
      });
    },
  )
  .get(
    "/:id/members",
    describeRoute({
      operationId: "listProjectMembers",
      tags: ["Project Members"],
      description: "List members of a project",
      responses: { 200: { description: "Project members and access context" } },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const result = await getProjectMembersCtrl(id, c.get("userId"));
      return c.json(result);
    },
  )
  .get(
    "/:id/members/available",
    describeRoute({
      operationId: "listAvailableProjectMembers",
      tags: ["Project Members"],
      description: "List workspace members who can be added to a project",
      responses: { 200: { description: "Available workspace members" } },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const result = await getAvailableProjectMembersCtrl(id, c.get("userId"));
      return c.json(result);
    },
  )
  .post(
    "/:id/members",
    describeRoute({
      operationId: "addProjectMembers",
      tags: ["Project Members"],
      description: "Add one or more workspace members to a project",
      responses: { 201: { description: "Project members added" } },
    }),
    validator("param", v.object({ id: v.string() })),
    validator(
      "json",
      v.object({
        userIds: v.pipe(v.array(v.string()), v.minLength(1)),
      }),
    ),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const { userIds } = c.req.valid("json");
      const result = await addProjectMembersCtrl(id, userIds, c.get("userId"));
      return c.json(result, 201);
    },
  )
  .patch(
    "/:id/members/:userId",
    describeRoute({
      operationId: "updateProjectMemberRole",
      tags: ["Project Members"],
      description: "Change a project member's role",
      responses: { 200: { description: "Project member role updated" } },
    }),
    validator("param", v.object({ id: v.string(), userId: v.string() })),
    validator("json", v.object({ role: v.picklist(PROJECT_ROLES) })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id, userId } = c.req.valid("param");
      const { role } = c.req.valid("json");
      const result = await updateProjectMemberRoleCtrl(
        id,
        userId,
        role,
        c.get("userId"),
      );
      return c.json(result);
    },
  )
  .delete(
    "/:id/members/:userId",
    describeRoute({
      operationId: "removeProjectMember",
      tags: ["Project Members"],
      description: "Remove a member from a project",
      responses: { 200: { description: "Project member removed" } },
    }),
    validator("param", v.object({ id: v.string(), userId: v.string() })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id, userId } = c.req.valid("param");
      const result = await removeProjectMemberCtrl(id, userId, c.get("userId"));
      return c.json(result);
    },
  )
  .get(
    "/:id",
    describeRoute({
      operationId: "getProject",
      tags: ["Projects"],
      description: "Get a specific project by ID",
      responses: {
        200: {
          description: "Project details",
          content: {
            "application/json": { schema: resolver(projectSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const workspaceId = c.get("workspaceId");
      const access = await requireProjectAccess(c.get("userId"), id, "view");
      const projectData = await getProjectCtrl(id, workspaceId);
      return c.json({
        ...projectData,
        projectRole: access.projectRole,
        canManage: access.canManage,
      });
    },
  )
  .put(
    "/:id",
    describeRoute({
      operationId: "updateProject",
      tags: ["Projects"],
      description: "Update an existing project",
      responses: {
        200: {
          description: "Project updated successfully",
          content: {
            "application/json": { schema: resolver(projectSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    validator(
      "json",
      v.object({
        name: v.string(),
        icon: v.string(),
        slug: v.string(),
        description: v.string(),
        isPublic: v.boolean(),
      }),
    ),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const { name, icon, slug, description, isPublic } = c.req.valid("json");
      const workspaceId = c.get("workspaceId");
      const userId = c.get("userId");
      await requireProjectAccess(userId, id, "manage");
      const updatedProject = await updateProjectCtrl(
        id,
        name,
        icon,
        slug,
        description,
        isPublic,
        workspaceId,
        userId,
      );
      return c.json(updatedProject);
    },
  )
  .delete(
    "/:id",
    describeRoute({
      operationId: "deleteProject",
      tags: ["Projects"],
      description: "Delete a project by ID",
      responses: {
        200: {
          description: "Project deleted successfully",
          content: {
            "application/json": { schema: resolver(projectSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const workspaceId = c.get("workspaceId");
      const userId = c.get("userId");
      await requireProjectAccess(userId, id, "manage");
      const deletedProject = await deleteProjectCtrl(id, workspaceId, userId);
      return c.json(deletedProject);
    },
  )
  .put(
    "/:id/archive",
    describeRoute({
      operationId: "archiveProject",
      tags: ["Projects"],
      description: "Archive a project by ID",
      responses: {
        200: {
          description: "Project archived successfully",
          content: {
            "application/json": { schema: resolver(projectSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const workspaceId = c.get("workspaceId");
      const userId = c.get("userId");
      await requireProjectAccess(userId, id, "manage");
      const archivedProject = await archiveProjectCtrl(id, workspaceId, userId);
      return c.json(archivedProject);
    },
  )
  .put(
    "/:id/unarchive",
    describeRoute({
      operationId: "unarchiveProject",
      tags: ["Projects"],
      description: "Unarchive a project by ID",
      responses: {
        200: {
          description: "Project unarchived successfully",
          content: {
            "application/json": { schema: resolver(projectSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromProject(),
    async (c) => {
      const { id } = c.req.valid("param");
      const workspaceId = c.get("workspaceId");
      const userId = c.get("userId");
      await requireProjectAccess(userId, id, "manage");
      const unarchivedProject = await unarchiveProjectCtrl(
        id,
        workspaceId,
        userId,
      );
      return c.json(unarchivedProject);
    },
  );

export default project;
