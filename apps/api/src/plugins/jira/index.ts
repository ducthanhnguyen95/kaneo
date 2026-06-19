import type { IntegrationPlugin } from "../types";
import { validateJiraConfig } from "./config";
import { handleTaskCreated } from "./events/task-created";
import { handleTaskDescriptionChanged } from "./events/task-description-changed";
import { handleTaskStatusChanged } from "./events/task-status-changed";
import { handleTaskTitleChanged } from "./events/task-title-changed";

/**
 * PLUGIN-1: Jira integration plugin (one-way Kaneo → Jira).
 *
 * Unlike the GitHub/Slack plugins, the Jira plugin never calls Jira directly.
 * Its event hooks only record intent into the sync outbox; the out-of-process
 * worker consumes the outbox and performs the Jira API calls under each user's
 * own credentials. EPIC 2 wires up status sync (create_issue + transition);
 * title/description sync land via update_field; priority/comment/assignee land
 * in later epics.
 */
export const jiraPlugin: IntegrationPlugin = {
  type: "jira",
  name: "Jira",
  onTaskCreated: handleTaskCreated,
  onTaskStatusChanged: handleTaskStatusChanged,
  onTaskTitleChanged: handleTaskTitleChanged,
  onTaskDescriptionChanged: handleTaskDescriptionChanged,
  validateConfig: validateJiraConfig,
};
