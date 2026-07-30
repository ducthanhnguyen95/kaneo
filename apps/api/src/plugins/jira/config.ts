import * as v from "valibot";

export const hierarchyStrategies = ["flat", "leaf", "tree"] as const;
export type HierarchyStrategy = (typeof hierarchyStrategies)[number];

export const syncFieldKeys = [
  "status",
  "assignee",
  "title",
  "description",
  "priority",
  "comment",
  "dueDate",
  "startDate",
  "estimate",
  "attachment",
  "labels",
] as const;

const syncFieldsSchema = v.object({
  status: v.optional(v.boolean()),
  assignee: v.optional(v.boolean()),
  title: v.optional(v.boolean()),
  description: v.optional(v.boolean()),
  priority: v.optional(v.boolean()),
  comment: v.optional(v.boolean()),
  dueDate: v.optional(v.boolean()),
  startDate: v.optional(v.boolean()),
  estimate: v.optional(v.boolean()),
  attachment: v.optional(v.boolean()),
  labels: v.optional(v.boolean()),
});

export const jiraConfigSchema = v.object({
  siteUrl: v.pipe(v.string(), v.url()),
  jiraProjectKey: v.pipe(v.string(), v.minLength(1)),
  defaultIssueType: v.pipe(v.string(), v.minLength(1)),
  createIssueOnTaskCreated: v.optional(v.boolean()),
  // New configurations use canonical workflow status names as keys. Legacy
  // column-slug keys remain valid and are resolved by the worker.
  statusMapping: v.optional(v.record(v.string(), v.string())),
  priorityMapping: v.optional(v.record(v.string(), v.string())),
  syncFields: v.optional(syncFieldsSchema),
  // Jira has no universal "start date" core field, so syncing it requires the
  // project's custom field id (e.g. "customfield_10015"). When unset, start
  // date changes are skipped (soft) even if syncFields.startDate is on.
  startDateFieldId: v.optional(v.string()),
  // Hierarchy (§8): MVP defaults to "flat"; "leaf"/"tree" are post-MVP.
  hierarchyStrategy: v.optional(v.picklist(hierarchyStrategies)),
  issueTypeMapping: v.optional(v.record(v.string(), v.string())),
  syncedTaskTypes: v.optional(v.array(v.string())),
});

export type JiraConfig = v.InferOutput<typeof jiraConfigSchema>;

export async function validateJiraConfig(
  config: unknown,
): Promise<{ valid: boolean; errors?: string[] }> {
  try {
    v.parse(jiraConfigSchema, config);
    return { valid: true };
  } catch (error) {
    if (error instanceof v.ValiError) {
      return {
        valid: false,
        errors: error.issues.map((issue) => issue.message),
      };
    }
    return {
      valid: false,
      errors: [error instanceof Error ? error.message : "Invalid config"],
    };
  }
}

export const defaultJiraConfig: Pick<
  JiraConfig,
  | "createIssueOnTaskCreated"
  | "hierarchyStrategy"
  | "syncFields"
  | "statusMapping"
  | "priorityMapping"
> = {
  createIssueOnTaskCreated: true,
  hierarchyStrategy: "flat",
  syncFields: {
    status: true,
    assignee: true,
    title: true,
    description: true,
    priority: true,
    comment: true,
    dueDate: true,
    startDate: true,
    estimate: true,
    attachment: true,
    labels: true,
  },
  statusMapping: {},
  priorityMapping: {},
};

export function getDefaultJiraConfig(
  siteUrl: string,
  jiraProjectKey: string,
  defaultIssueType = "Task",
): JiraConfig {
  return {
    siteUrl,
    jiraProjectKey,
    defaultIssueType,
    ...defaultJiraConfig,
  };
}
