import assert from "node:assert/strict";
import test from "node:test";
import type { OutboxItem } from "../types";
import { buildDeadLetterAlertText } from "./slack-alert";

function makeItem(payload: Record<string, unknown>): OutboxItem {
  return {
    id: "outbox-1",
    integrationId: "integration-1",
    taskId: "task-1",
    projectId: "project-1",
    workspaceId: "workspace-1",
    actorUserId: "user-1",
    actor: {
      id: "user-1",
      name: "Kaneo User",
      email: "user@example.com",
    },
    operation: "transition",
    payload,
    dedupeKey: "transition:task-1",
    status: "processing",
    attempts: 2,
    maxAttempts: 6,
  };
}

test("Jira sync alert shows the canonical target status", () => {
  const text = buildDeadLetterAlertText({
    item: makeItem({
      targetStatusName: "Ready for QA",
      targetStatus: "ready-for-qa",
    }),
    reason: "No matching Jira transition",
    code: "invalid_transition",
    issueKey: "KAN-42",
    issueUrl: "https://jira.example.com/browse/KAN-42",
  });

  assert.match(text, /Invalid workflow transition/);
  assert.match(text, /Target status: `Ready for QA`/);
  assert.match(text, /KAN-42/);
  assert.match(text, /Kaneo User \(user@example\.com\)/);
  assert.match(text, /No matching Jira transition/);
});

test("Jira sync alert still supports a legacy status payload", () => {
  const text = buildDeadLetterAlertText({
    item: makeItem({ targetStatus: "in-progress" }),
    reason: "Invalid target",
    code: "invalid_target_status",
  });

  assert.match(text, /Target status: `in-progress`/);
});
