import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import db from "../database";
import { taskRelationTable, taskTable } from "../database/schema";
import { requireProjectAccess } from "../utils/project-access";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import createTaskRelation from "./controllers/create-task-relation";
import deleteTaskRelation from "./controllers/delete-task-relation";
import getTaskRelations from "./controllers/get-task-relations";

const taskRelationSchema = v.object({
  id: v.string(),
  sourceTaskId: v.string(),
  targetTaskId: v.string(),
  relationType: v.string(),
  createdAt: v.date(),
});

const taskRelation = new Hono<{
  Variables: {
    userId: string;
  };
}>()
  .get(
    "/:taskId",
    describeRoute({
      operationId: "getTaskRelations",
      tags: ["Task Relations"],
      description: "Get all relations for a task",
      responses: {
        200: {
          description: "Task relations with associated task data",
          content: {
            "application/json": { schema: resolver(v.any()) },
          },
        },
      },
    }),
    validator("param", v.object({ taskId: v.string() })),
    workspaceAccess.fromTaskId("taskId"),
    async (c) => {
      const { taskId } = c.req.valid("param");
      const relations = await getTaskRelations(taskId);
      return c.json(relations);
    },
  )
  .post(
    "/",
    describeRoute({
      operationId: "createTaskRelation",
      tags: ["Task Relations"],
      description: "Create a relation between two tasks",
      responses: {
        200: {
          description: "Task relation created successfully",
          content: {
            "application/json": { schema: resolver(taskRelationSchema) },
          },
        },
      },
    }),
    validator(
      "json",
      v.object({
        sourceTaskId: v.string(),
        targetTaskId: v.string(),
        relationType: v.picklist(["subtask", "blocks", "related"]),
      }),
    ),
    async (c, next) => {
      const userId = c.get("userId");
      if (!userId) {
        throw new HTTPException(401, { message: "Unauthorized" });
      }
      const { sourceTaskId, targetTaskId } = c.req.valid("json");
      const tasks = await db
        .select({ id: taskTable.id, projectId: taskTable.projectId })
        .from(taskTable)
        .where(inArray(taskTable.id, [sourceTaskId, targetTaskId]));
      const sourceTask = tasks.find((task) => task.id === sourceTaskId);
      const targetTask = tasks.find((task) => task.id === targetTaskId);
      if (!sourceTask) {
        throw new HTTPException(404, { message: "Source task not found" });
      }
      if (!targetTask) {
        throw new HTTPException(404, { message: "Target task not found" });
      }
      if (sourceTask.projectId !== targetTask.projectId) {
        throw new HTTPException(400, {
          message: "Task relations must stay within the same project",
        });
      }
      await requireProjectAccess(userId, sourceTask.projectId, "view");
      return next();
    },
    async (c) => {
      const userId = c.get("userId");
      const { sourceTaskId, targetTaskId, relationType } = c.req.valid("json");
      const relation = await createTaskRelation({
        sourceTaskId,
        targetTaskId,
        relationType,
        userId,
      });
      return c.json(relation);
    },
  )
  .delete(
    "/:id",
    describeRoute({
      operationId: "deleteTaskRelation",
      tags: ["Task Relations"],
      description: "Delete a task relation",
      responses: {
        200: {
          description: "Task relation deleted successfully",
          content: {
            "application/json": { schema: resolver(taskRelationSchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    async (c, next) => {
      const userId = c.get("userId");
      if (!userId) {
        throw new HTTPException(401, { message: "Unauthorized" });
      }
      const { id } = c.req.valid("param");
      const [rel] = await db
        .select({
          sourceTaskId: taskRelationTable.sourceTaskId,
          targetTaskId: taskRelationTable.targetTaskId,
        })
        .from(taskRelationTable)
        .where(eq(taskRelationTable.id, id))
        .limit(1);
      if (!rel) {
        throw new HTTPException(404, { message: "Task relation not found" });
      }
      const tasks = await db
        .select({ projectId: taskTable.projectId })
        .from(taskTable)
        .where(inArray(taskTable.id, [rel.sourceTaskId, rel.targetTaskId]));
      if (tasks.length === 0) {
        throw new HTTPException(404, { message: "Task not found" });
      }
      for (const projectId of new Set(tasks.map((task) => task.projectId))) {
        await requireProjectAccess(userId, projectId, "view");
      }
      return next();
    },
    async (c) => {
      const userId = c.get("userId");
      const { id } = c.req.valid("param");
      const relation = await deleteTaskRelation(id, userId);
      return c.json(relation);
    },
  );

export default taskRelation;
