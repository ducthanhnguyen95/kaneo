import { describe, expect, it } from "vitest";
import { isSystemServiceRouteAllowed } from "../../../apps/api/src/utils/system-service-access";

describe("system service route allowlist", () => {
  it.each([
    ["GET", "/api/integration/workspaces"],
    ["GET", "/api/integration/projects/grouped"],
    ["GET", "/api/task/task-1"],
    ["POST", "/api/task/project-1"],
    ["GET", "/api/slack-integration/project/project-1"],
  ])("allows %s %s for the Slack service", (method, path) => {
    expect(isSystemServiceRouteAllowed(method, path)).toBe(true);
  });

  it.each([
    ["DELETE", "/api/task/task-1"],
    ["PUT", "/api/task/task-1"],
    ["GET", "/api/project/project-1/members"],
    ["PATCH", "/api/project/project-1/members/user-1"],
    ["DELETE", "/api/gitea-integration/integration-1"],
    ["GET", "/api/gitea-integration/project/project-1"],
  ])("rejects %s %s outside the service scope", (method, path) => {
    expect(isSystemServiceRouteAllowed(method, path)).toBe(false);
  });
});
