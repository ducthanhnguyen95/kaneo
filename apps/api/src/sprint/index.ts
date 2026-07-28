import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import { sprintSchema } from "../schemas";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import completeSprintCtrl from "./controllers/complete-sprint";
import createSprintCtrl from "./controllers/create-sprint";
import deleteSprintCtrl from "./controllers/delete-sprint";
import getSprintsCtrl from "./controllers/get-sprints";
import startSprintCtrl from "./controllers/start-sprint";
import updateSprintCtrl from "./controllers/update-sprint";
import { SprintDuration } from "./sprintDuration";

const sprint = new Hono<{
  Variables: {
    userId: string;
    workspaceId: string;
  };
}>()
  .get(
    "/:projectId",
    describeRoute({
      operationId: "listSprints",
      tags: ["Sprints"],
      description: "Get all sprints for a project",
      responses: {
        200: {
          description: "List of sprints ordered by status then newest-first",
          content: {
            "application/json": { schema: resolver(v.array(sprintSchema)) },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    validator(
      "query",
      v.optional(
        v.object({
          status: v.optional(v.string()),
        }),
      ),
    ),
    workspaceAccess.fromProject("projectId"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const { status } = c.req.valid("query") || {};
      const statuses = status ? status.split(",") : undefined;
      const sprints = await getSprintsCtrl(projectId, statuses);
      return c.json(sprints);
    },
  )
  .post(
    "/:projectId",
    describeRoute({
      operationId: "createSprint",
      tags: ["Sprints"],
      description:
        "Instantly create a planned sprint with an auto-generated name",
      responses: {
        200: {
          description: "Sprint created successfully",
          content: {
            "application/json": { schema: resolver(sprintSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ projectId: v.string() })),
    workspaceAccess.fromProject("projectId", "manage"),
    async (c) => {
      const { projectId } = c.req.valid("param");
      const created = await createSprintCtrl(projectId, c.get("userId"));
      return c.json(created);
    },
  )
  .put(
    "/:id",
    describeRoute({
      operationId: "updateSprint",
      tags: ["Sprints"],
      description: "Update a sprint's name, goal, and dates",
      responses: {
        200: {
          description: "Sprint updated successfully",
          content: {
            "application/json": { schema: resolver(sprintSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    validator(
      "json",
      v.object({
        name: v.optional(v.string()),
        goal: v.optional(v.nullable(v.string())),
        duration: v.optional(v.enum_(SprintDuration)),
        startDate: v.optional(v.nullable(v.string())),
        endDate: v.optional(v.nullable(v.string())),
      }),
    ),
    workspaceAccess.fromSprint("id", "manage"),
    async (c) => {
      const { id } = c.req.valid("param");
      const data = c.req.valid("json");
      const updated = await updateSprintCtrl(id, data, c.get("userId"));
      return c.json(updated);
    },
  )
  .put(
    "/:id/start",
    describeRoute({
      operationId: "startSprint",
      tags: ["Sprints"],
      description: "Activate sprint and update its details",
      responses: {
        200: {
          description: "Sprint started successfully",
          content: {
            "application/json": { schema: resolver(sprintSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    validator(
      "json",
      v.object({
        name: v.optional(v.string()),
        goal: v.optional(v.nullable(v.string())),
        duration: v.optional(v.enum_(SprintDuration)),
        startDate: v.optional(v.nullable(v.string())),
        endDate: v.optional(v.nullable(v.string())),
      }),
    ),
    workspaceAccess.fromSprint("id", "manage"),
    async (c) => {
      const { id } = c.req.valid("param");
      const data = c.req.valid("json");
      const updated = await startSprintCtrl(id, data, c.get("userId"));
      return c.json(updated);
    },
  )
  .put(
    "/:id/complete",
    describeRoute({
      operationId: "completeSprint",
      tags: ["Sprints"],
      description: "Complete sprint and move incomplete tasks",
      responses: {
        200: {
          description: "Sprint completed successfully",
          content: {
            "application/json": { schema: resolver(sprintSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    validator(
      "json",
      v.object({
        destinationSprintId: v.optional(v.nullable(v.string())),
      }),
    ),
    workspaceAccess.fromSprint("id", "manage"),
    async (c) => {
      const { id } = c.req.valid("param");
      const data = c.req.valid("json");
      const updated = await completeSprintCtrl(id, data, c.get("userId"));
      return c.json(updated);
    },
  )
  .delete(
    "/:id",
    describeRoute({
      operationId: "deleteSprint",
      tags: ["Sprints"],
      description: "Delete an empty planned sprint",
      responses: {
        200: {
          description: "Sprint deleted successfully",
          content: {
            "application/json": {
              schema: resolver(v.object({ success: v.boolean() })),
            },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromSprint("id", "manage"),
    async (c) => {
      const { id } = c.req.valid("param");
      await deleteSprintCtrl(id, c.get("userId"));
      return c.json({ success: true });
    },
  );

export default sprint;
