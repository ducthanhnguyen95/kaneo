import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import { checkProjectConflicts } from "./controllers/check-project-conflicts";
import { getProjectWorkflow } from "./controllers/get-project-workflow";
import { getWorkspaceWorkflow } from "./controllers/get-workspace-workflow";
import { resolveProjectConflicts } from "./controllers/resolve-project-conflicts";
import { toggleProjectScheme } from "./controllers/toggle-project-scheme";
import { updateProjectWorkflow } from "./controllers/update-project-workflow";
import { updateWorkspaceWorkflow } from "./controllers/update-workspace-workflow";

const statusItemSchema = v.object({
  id: v.optional(v.string()),
  name: v.string(),
  category: v.string(),
  position: v.number(),
});

const workflowStatus = new Hono<{
  Variables: {
    userId: string;
  };
}>()
  // 1. Get Workspace Workflow Scheme
  .get(
    "/workspace/:workspaceId",
    describeRoute({
      operationId: "getWorkspaceWorkflow",
      tags: ["Workflow Status"],
      description: "Get workflow statuses for all issue types in a workspace",
      responses: {
        200: {
          description: "List of workspace workflow statuses",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", v.object({ workspaceId: v.string() })),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      const result = await getWorkspaceWorkflow(workspaceId);
      return c.json(result);
    },
  )

  // 2. Update Workspace Workflow Scheme for a specific type
  .post(
    "/workspace/:workspaceId/type/:type",
    describeRoute({
      operationId: "updateWorkspaceWorkflow",
      tags: ["Workflow Status"],
      description:
        "Update workflow statuses for a specific issue type in a workspace",
      responses: {
        200: {
          description: "Updated workspace workflow statuses for the type",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator(
      "param",
      v.object({
        workspaceId: v.string(),
        type: v.string(),
      }),
    ),
    validator(
      "json",
      v.object({
        statuses: v.array(statusItemSchema),
        statusMappings: v.optional(
          v.array(
            v.object({
              fromStatusId: v.string(),
              toStatusId: v.string(),
            }),
          ),
        ),
      }),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId, type } = c.req.valid("param");
      const { statuses, statusMappings } = c.req.valid("json");
      const result = await updateWorkspaceWorkflow(
        workspaceId,
        type,
        statuses,
        statusMappings,
      );
      return c.json(result);
    },
  )

  // 3. Get Project Workflow
  .get(
    "/project/:projectId",
    describeRoute({
      operationId: "getProjectWorkflow",
      tags: ["Workflow Status"],
      description: "Get project workflow statuses (inherited or custom)",
      responses: {
        200: {
          description: "Project workflow configuration and statuses",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    workspaceAccess.fromProject("projectId"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const result = await getProjectWorkflow(projectId);
      return c.json(result);
    },
  )

  // 4. Update Project Custom Workflow for a specific type
  .post(
    "/project/:projectId/type/:type",
    describeRoute({
      operationId: "updateProjectWorkflow",
      tags: ["Workflow Status"],
      description:
        "Update custom project workflow statuses for a specific type",
      responses: {
        200: {
          description: "Updated project custom workflow statuses",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator(
      "param",
      v.object({
        projectId: v.string(),
        type: v.string(),
      }),
    ),
    validator(
      "json",
      v.object({
        statuses: v.array(statusItemSchema),
        statusMappings: v.optional(
          v.array(
            v.object({
              fromStatusId: v.string(),
              toStatusId: v.string(),
            }),
          ),
        ),
      }),
    ),
    workspaceAccess.fromProject("projectId"),
    async (c) => {
      const { projectId, type } = c.req.valid("param");
      const { statuses, statusMappings } = c.req.valid("json");
      const result = await updateProjectWorkflow(
        projectId,
        type,
        statuses,
        statusMappings,
      );
      return c.json(result);
    },
  )

  // 5. Toggle Project Scheme
  .patch(
    "/project/:projectId/toggle-scheme",
    describeRoute({
      operationId: "toggleProjectScheme",
      tags: ["Workflow Status"],
      description: "Toggle applyWorkflowScheme for a project",
      responses: {
        200: {
          description: "Scheme toggled successfully",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator(
      "json",
      v.object({
        applyWorkflowScheme: v.boolean(),
      }),
    ),
    workspaceAccess.fromProject("projectId"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const { applyWorkflowScheme } = c.req.valid("json");
      const result = await toggleProjectScheme(projectId, applyWorkflowScheme);
      return c.json(result);
    },
  )

  // 6. Check Project Conflicts
  .get(
    "/project/:projectId/check-conflicts",
    describeRoute({
      operationId: "checkProjectConflicts",
      tags: ["Workflow Status"],
      description:
        "Check status conflicts when toggling Apply Workflow Scheme to ON",
      responses: {
        200: {
          description: "Conflict check results",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    workspaceAccess.fromProject("projectId"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const result = await checkProjectConflicts(projectId);
      return c.json(result);
    },
  )

  // 7. Resolve Project Conflicts
  .post(
    "/project/:projectId/resolve-conflicts",
    describeRoute({
      operationId: "resolveProjectConflicts",
      tags: ["Workflow Status"],
      description: "Resolve status conflicts and enable Apply Workflow Scheme",
      responses: {
        200: {
          description: "Conflicts resolved successfully",
          content: { "application/json": { schema: resolver(v.any()) } },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator(
      "json",
      v.object({
        mappings: v.array(
          v.object({
            type: v.string(),
            fromStatus: v.string(),
            toStatus: v.string(),
          }),
        ),
      }),
    ),
    workspaceAccess.fromProject("projectId"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const { mappings } = c.req.valid("json");
      const result = await resolveProjectConflicts(projectId, mappings);
      return c.json(result);
    },
  );

export default workflowStatus;
