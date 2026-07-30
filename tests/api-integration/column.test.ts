import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import db, { schema } from "../../apps/api/src/database";
import { createApp } from "../../apps/api/src/index";
import { mockAuthenticatedSession } from "./helpers/auth";
import { resetTestDatabase } from "./helpers/database";
import {
  createProjectFixture,
  createWorkspaceMember,
} from "./helpers/fixtures";

describe("API integration: Kanban column sorting", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("sorts project status columns using baseline 'task' and relative positioning", async () => {
    const member = await createWorkspaceMember();
    const { project } = await createProjectFixture({
      workspaceId: member.workspace.id,
    });

    // Update project to use project-scoped workflow
    await db
      .update(schema.projectTable)
      .set({ applyWorkflowScheme: false })
      .where(eq(schema.projectTable.id, project.id));

    // Clean out default workspace and project-scoped workflow statuses for a clean test
    await db.delete(schema.workflowStatusTable);

    // Insert task statuses:
    // Categories:
    // - todo: backlog, todo
    // - in_progress: testing, inprogress, pending
    // - done: done
    const statuses = [
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "task",
        name: "backlog",
        category: "todo",
        position: 0,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "task",
        name: "todo",
        category: "todo",
        position: 1,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "task",
        name: "testing",
        category: "in_progress",
        position: 2,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "task",
        name: "inprogress",
        category: "in_progress",
        position: 3,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "task",
        name: "done",
        category: "done",
        position: 4,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "task",
        name: "pending",
        category: "in_progress",
        position: 5,
      },
      // Insert story statuses:
      // - todo (already in L)
      // - qc testing (new, placed after todo and before inprogress)
      // - inprogress (already in L)
      // - done (already in L)
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "story",
        name: "todo",
        category: "todo",
        position: 0,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "story",
        name: "qc testing",
        category: "in_progress",
        position: 1,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "story",
        name: "inprogress",
        category: "in_progress",
        position: 2,
      },
      {
        id: `status-${randomUUID()}`,
        scope: "project",
        projectId: project.id,
        type: "story",
        name: "done",
        category: "done",
        position: 3,
      },
    ];

    await db.insert(schema.workflowStatusTable).values(statuses);

    mockAuthenticatedSession(member.user);
    const { app } = createApp();

    const response = await app.request(`/api/column/${project.id}`, {
      method: "GET",
    });

    expect(response.status).toBe(200);
    const columns = (await response.json()) as Array<{ name: string }>;
    const columnNames = columns.map((col) => col.name);

    // Expected final sorted order:
    // "backlog, todo, qc testing, testing, inprogress, done, pending"
    expect(columnNames).toEqual([
      "backlog",
      "todo",
      "qc testing",
      "testing",
      "inprogress",
      "done",
      "pending",
    ]);
  });
});
