import assert from "node:assert/strict";
import test from "node:test";
import {
  getTargetStatusPayload,
  looksLikeWorkflowStatusId,
  resolveTargetStatusName,
} from "./status-mapping";

test("reads new and legacy transition payloads", () => {
  assert.deepEqual(
    getTargetStatusPayload({
      targetStatusName: "Ready for QA",
      targetStatus: "ready-for-qa",
      targetStatusAliases: ["qa-ready"],
    }),
    {
      name: "Ready for QA",
      aliases: ["qa-ready", "ready-for-qa"],
    },
  );
  assert.deepEqual(getTargetStatusPayload({ targetStatus: "in-progress" }), {
    name: "in-progress",
    aliases: [],
  });
});

test("resolves exact, normalized, and explicit legacy mappings", () => {
  assert.equal(
    resolveTargetStatusName(
      { name: "In Review", aliases: [] },
      { "In Review": "Review" },
    ),
    "Review",
  );
  assert.equal(
    resolveTargetStatusName(
      { name: "In Review", aliases: [] },
      { "in-review": "QA Review" },
    ),
    "QA Review",
  );
  assert.equal(
    resolveTargetStatusName(
      { name: "Ready for QA", aliases: ["qa-ready"] },
      { "qa-ready": "Quality Gate" },
    ),
    "Quality Gate",
  );
});

test("humanizes legacy slugs and preserves canonical names", () => {
  assert.equal(
    resolveTargetStatusName({ name: "in-progress", aliases: [] }, undefined),
    "In Progress",
  );
  assert.equal(
    resolveTargetStatusName({ name: "QC Inprogress", aliases: [] }, undefined),
    "QC Inprogress",
  );
});

test("detects workflow status identifiers that must not reach Jira", () => {
  assert.equal(
    looksLikeWorkflowStatusId("status_0123456789abcdef0123456789abcdef"),
    true,
  );
  assert.equal(
    looksLikeWorkflowStatusId("7f1f77bc-8e22-4dc8-b832-442ac6f512f5"),
    true,
  );
  assert.equal(looksLikeWorkflowStatusId("Ready for QA"), false);
});
