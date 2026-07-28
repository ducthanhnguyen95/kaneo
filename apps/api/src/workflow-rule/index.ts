import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import deleteWorkflowRule from "./controllers/delete-workflow-rule";
import getWorkflowRules from "./controllers/get-workflow-rules";
import upsertWorkflowRule from "./controllers/upsert-workflow-rule";

const workflowRule = new Hono<{
  Variables: {
    userId: string;
  };
}>()
  .get(
    "/:projectId",
    describeRoute({
      operationId: "getWorkflowRules",
      tags: ["Workflow Rules"],
      description: "Get all workflow rules for a project",
      responses: {
        200: {
          description: "List of workflow rules",
          content: {
            "application/json": { schema: resolver(v.any()) },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const rules = await getWorkflowRules(projectId);
      return c.json(rules);
    },
  )
  .put(
    "/:projectId",
    describeRoute({
      operationId: "upsertWorkflowRule",
      tags: ["Workflow Rules"],
      description: "Create or update a workflow rule",
      responses: {
        200: {
          description: "Workflow rule upserted successfully",
          content: {
            "application/json": { schema: resolver(v.any()) },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator(
      "json",
      v.object({
        integrationType: v.string(),
        eventType: v.string(),
        columnId: v.optional(v.string()),
        statusId: v.optional(v.string()),
      }),
    ),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const { integrationType, eventType, columnId, statusId } =
        c.req.valid("json");
      const targetStatusId = statusId || columnId;
      if (!targetStatusId) {
        throw new HTTPException(400, {
          message: "statusId or columnId is required",
        });
      }
      const result = await upsertWorkflowRule({
        projectId,
        integrationType,
        eventType,
        statusId: targetStatusId,
      });
      return c.json(result);
    },
  )
  .delete(
    "/:id",
    describeRoute({
      operationId: "deleteWorkflowRule",
      tags: ["Workflow Rules"],
      description: "Delete a workflow rule",
      responses: {
        200: {
          description: "Workflow rule deleted successfully",
          content: {
            "application/json": { schema: resolver(v.any()) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromWorkflowRule("id", "manage"),
    async (c) => {
      const { id } = c.req.valid("param");
      const result = await deleteWorkflowRule(id);
      return c.json(result);
    },
  );

export default workflowRule;
