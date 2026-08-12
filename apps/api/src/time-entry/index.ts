import { Hono } from "hono";
import { describeRoute, resolver, validator } from "hono-openapi";
import * as v from "valibot";
import { timeEntrySchema } from "../schemas";
import { requireWorkspaceAdmin } from "../utils/validate-workspace-access";
import { workspaceAccess } from "../utils/workspace-access-middleware";
import createTimeEntry from "./controllers/create-time-entry";
import deleteTimeEntry from "./controllers/delete-time-entry";
import getEmployeeTimesheet from "./controllers/get-employee-timesheet";
import getMyTimeLogs from "./controllers/get-my-time-logs";
import getTimeEntriesByTaskId from "./controllers/get-time-entries";
import getTimeEntry from "./controllers/get-time-entry";
import getWorkspaceTimesheet from "./controllers/get-workspace-timesheet";
import updateTimeEntry from "./controllers/update-time-entry";

const timeEntry = new Hono<{
  Variables: {
    userId: string;
  };
}>()
  .get(
    "/my-logs/:workspaceId",
    describeRoute({
      operationId: "getMyTimeLogs",
      tags: ["Time Entries"],
      description:
        "Get all time entries for the current user in a workspace, grouped by period",
      responses: {
        200: {
          description: "User time logs with stats",
          content: {
            "application/json": { schema: resolver(v.any()) },
          },
        },
      },
    }),
    validator("param", v.object({ workspaceId: v.string() })),
    validator(
      "query",
      v.optional(
        v.object({
          period: v.optional(
            v.picklist([
              "today",
              "this_week",
              "this_month",
              "this_year",
              "custom",
            ]),
          ),
          from: v.optional(v.string()),
          to: v.optional(v.string()),
        }),
      ),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      const query = c.req.valid("query") ?? {};
      const userId = c.get("userId");
      const result = await getMyTimeLogs({
        workspaceId,
        userId,
        period: query.period ?? "this_week",
        from: query.from,
        to: query.to,
      });
      return c.json(result);
    },
  )
  .get(
    "/timesheet/:workspaceId",
    describeRoute({
      operationId: "getWorkspaceTimesheet",
      tags: ["Time Entries"],
      description:
        "Get all members' time entries in a workspace for the selected period",
      responses: {
        200: {
          description: "Workspace timesheet entries with stats",
          content: {
            "application/json": { schema: resolver(v.any()) },
          },
        },
      },
    }),
    validator("param", v.object({ workspaceId: v.string() })),
    validator(
      "query",
      v.optional(
        v.object({
          period: v.optional(
            v.picklist([
              "today",
              "this_week",
              "this_month",
              "this_year",
              "custom",
            ]),
          ),
          from: v.optional(v.string()),
          to: v.optional(v.string()),
        }),
      ),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId } = c.req.valid("param");
      await requireWorkspaceAdmin(c.get("userId"), workspaceId);
      const query = c.req.valid("query") ?? {};
      const result = await getWorkspaceTimesheet({
        workspaceId,
        viewerId: c.get("userId"),
        period: query.period ?? "this_week",
        from: query.from,
        to: query.to,
      });
      return c.json(result);
    },
  )
  .get(
    "/timesheet/:workspaceId/employee/:userId",
    describeRoute({
      operationId: "getEmployeeTimesheet",
      tags: ["Time Entries"],
      description:
        "Get the full time entry history of a single member across all projects in a workspace (BR-05)",
      responses: {
        200: {
          description: "Employee timesheet entries with stats",
          content: {
            "application/json": { schema: resolver(v.any()) },
          },
        },
      },
    }),
    validator(
      "param",
      v.object({ workspaceId: v.string(), userId: v.string() }),
    ),
    workspaceAccess.fromParam("workspaceId"),
    async (c) => {
      const { workspaceId, userId } = c.req.valid("param");
      await requireWorkspaceAdmin(c.get("userId"), workspaceId);
      const result = await getEmployeeTimesheet({
        workspaceId,
        userId,
        viewerId: c.get("userId"),
      });
      return c.json(result);
    },
  )
  .get(
    "/task/:taskId",
    describeRoute({
      operationId: "getTaskTimeEntries",
      tags: ["Time Entries"],
      description: "Get all time entries for a specific task",
      responses: {
        200: {
          description: "List of time entries for the task",
          content: {
            "application/json": { schema: resolver(v.array(timeEntrySchema)) },
          },
        },
      },
    }),
    validator("param", v.object({ taskId: v.string() })),
    workspaceAccess.fromTaskId(),
    async (c) => {
      const { taskId } = c.req.valid("param");
      const timeEntries = await getTimeEntriesByTaskId(taskId);
      return c.json(timeEntries);
    },
  )
  .get(
    "/:id",
    describeRoute({
      operationId: "getTimeEntry",
      tags: ["Time Entries"],
      description: "Get a specific time entry by ID",
      responses: {
        200: {
          description: "Time entry details",
          content: {
            "application/json": { schema: resolver(timeEntrySchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromTimeEntry(),
    async (c) => {
      const { id } = c.req.valid("param");
      const timeEntry = await getTimeEntry(id);
      return c.json(timeEntry);
    },
  )
  .post(
    "/",
    describeRoute({
      operationId: "createTimeEntry",
      tags: ["Time Entries"],
      description: "Create a new time entry for a task",
      responses: {
        200: {
          description: "Time entry created successfully",
          content: {
            "application/json": { schema: resolver(timeEntrySchema) },
          },
        },
      },
    }),
    validator(
      "json",
      v.object({
        taskId: v.string(),
        startTime: v.optional(v.string()),
        endTime: v.optional(v.string()),
        duration: v.optional(
          v.pipe(v.number(), v.minValue(0), v.maxValue(1440)),
        ),
        description: v.optional(v.string()),
      }),
    ),
    workspaceAccess.fromTaskId(),
    async (c) => {
      const { taskId, startTime, endTime, duration, description } =
        c.req.valid("json");
      const userId = c.get("userId");
      const timeEntry = await createTimeEntry({
        taskId,
        userId,
        startTime: startTime ? new Date(startTime) : new Date(),
        endTime: endTime ? new Date(endTime) : undefined,
        duration,
        description,
      });
      return c.json(timeEntry);
    },
  )
  .delete(
    "/:id",
    describeRoute({
      operationId: "deleteTimeEntry",
      tags: ["Time Entries"],
      description: "Delete a time entry",
      responses: {
        200: {
          description: "Time entry deleted successfully",
          content: {
            "application/json": {
              schema: resolver(v.object({ id: v.string() })),
            },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    workspaceAccess.fromTimeEntry(),
    async (c) => {
      const { id } = c.req.valid("param");
      const result = await deleteTimeEntry(id);
      return c.json(result);
    },
  )
  .put(
    "/:id",
    describeRoute({
      operationId: "updateTimeEntry",
      tags: ["Time Entries"],
      description: "Update an existing time entry",
      responses: {
        200: {
          description: "Time entry updated successfully",
          content: {
            "application/json": { schema: resolver(timeEntrySchema) },
          },
        },
      },
    }),
    validator("param", v.object({ id: v.string() })),
    validator(
      "json",
      v.object({
        startTime: v.string(),
        endTime: v.optional(v.string()),
        description: v.optional(v.string()),
      }),
    ),
    workspaceAccess.fromTimeEntry(),
    async (c) => {
      const { id } = c.req.valid("param");
      const { startTime, endTime, description } = c.req.valid("json");
      const timeEntry = await updateTimeEntry({
        timeEntryId: id,
        startTime: new Date(startTime),
        endTime: endTime ? new Date(endTime) : undefined,
        description,
      });
      return c.json(timeEntry);
    },
  );

export default timeEntry;
