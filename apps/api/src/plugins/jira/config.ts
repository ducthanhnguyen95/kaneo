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
] as const;

const syncFieldsSchema = v.object({
  status: v.optional(v.boolean()),
  assignee: v.optional(v.boolean()),
  title: v.optional(v.boolean()),
  description: v.optional(v.boolean()),
  priority: v.optional(v.boolean()),
  comment: v.optional(v.boolean()),
});

export const jiraConfigSchema = v.object({
  siteUrl: v.pipe(v.string(), v.url()),
  jiraProjectKey: v.pipe(v.string(), v.minLength(1)),
  defaultIssueType: v.pipe(v.string(), v.minLength(1)),
  createIssueOnTaskCreated: v.optional(v.boolean()),
  statusMapping: v.optional(v.record(v.string(), v.string())),
  priorityMapping: v.optional(v.record(v.string(), v.string())),
  syncFields: v.optional(syncFieldsSchema),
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
