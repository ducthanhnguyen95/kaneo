import { createId } from "@paralleldrive/cuid2";
import { relations, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const userTable = pgTable("user", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified")
    .$defaultFn(() => false)
    .notNull(),
  image: text("image"),
  locale: text("locale"),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  isAnonymous: boolean("is_anonymous").default(false),
});

export const sessionTable = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
    activeTeamId: text("active_team_id"),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

export const accountTable = pgTable(
  "account",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      mode: "date",
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      mode: "date",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("account_userId_idx").on(table.userId)],
);

export const verificationTable = pgTable(
  "verification",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const workspaceTable = pgTable("workspace", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  metadata: text("metadata"),
  description: text("description"),
  createdAt: timestamp("created_at", { mode: "date" }).notNull(),
});

export const workspaceUserTable = pgTable(
  "workspace_member",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
      }),
    role: text("role").default("member").notNull(),
    joinedAt: timestamp("joined_at", { mode: "date" }).notNull(),
  },
  (table) => [
    index("workspace_member_workspaceId_idx").on(table.workspaceId),
    index("workspace_member_userId_idx").on(table.userId),
  ],
);

export const teamTable = pgTable(
  "team",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").$onUpdate(
      () => /* @__PURE__ */ new Date(),
    ),
  },
  (table) => [index("team_workspaceId_idx").on(table.workspaceId)],
);

export const teamMemberTable = pgTable(
  "team_member",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => teamTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    role: text("role"),
    createdAt: timestamp("created_at"),
  },
  (table) => [
    index("teamMember_teamId_idx").on(table.teamId),
    index("teamMember_userId_idx").on(table.userId),
  ],
);

export const invitationTable = pgTable(
  "invitation",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    teamId: text("team_id"),
    status: text("status").default("pending").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("invitation_workspaceId_idx").on(table.workspaceId),
    index("invitation_email_idx").on(table.email),
  ],
);

export const slackReminderSettingTable = pgTable("slack_reminder_setting", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  dueDateReminderTime: text("due_date_reminder_time")
    .default("00:05")
    .notNull(),
  dueDateReminderDays: integer("due_date_reminder_days").default(3).notNull(),
  overdueWarningTime: text("overdue_warning_time").default("06:00").notNull(),
  overdueWarningDays: integer("overdue_warning_days").default(1).notNull(),
  dailyDigestTime: text("daily_digest_time").default("09:00").notNull(),
  dailyDigestDaysOfWeek: jsonb("daily_digest_days_of_week")
    .notNull()
    .default([1, 2, 3, 4, 5]),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const projectTable = pgTable(
  "project",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    slug: text("slug").notNull(),
    icon: text("icon").default("Layout"),
    name: text("name").notNull(),
    description: text("description"),
    // Monotonic counter for default sprint names (BR-03). Never decreases,
    // even when sprints are deleted, so sprint numbers stay unique per project.
    sprintSeq: integer("sprint_seq").notNull().default(0),
    slackReminderSettingId: text("slack_reminder_setting_id").references(
      () => slackReminderSettingTable.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    isPublic: boolean("is_public").default(false),
    archivedAt: timestamp("archived_at", { mode: "date" }),
    applyWorkflowScheme: boolean("apply_workflow_scheme")
      .default(true)
      .notNull(),
  },
  (table) => [
    unique("project_workspace_id_id_unique").on(table.workspaceId, table.id),
  ],
);

export const projectMemberTable = pgTable(
  "project_member",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    role: text("role").default("member").notNull(),
    joinedAt: timestamp("joined_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    unique("project_member_project_id_user_id_unique").on(
      table.projectId,
      table.userId,
    ),
    index("project_member_project_id_idx").on(table.projectId),
    index("project_member_user_id_idx").on(table.userId),
    check("project_member_role_check", sql`${table.role} in ('pm', 'member')`),
  ],
);

export const sprintTable = pgTable(
  "sprint",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    name: text("name").notNull(),
    goal: text("goal"),
    duration: text("duration").notNull().default("custom"),
    status: text("status").notNull().default("planned"),
    startDate: timestamp("start_date", { mode: "date" }),
    endDate: timestamp("end_date", { mode: "date" }),
    deletedAt: timestamp("deleted_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("sprint_projectId_idx").on(table.projectId)],
);

export const columnTable = pgTable(
  "column",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    position: integer("position").notNull().default(0),
    icon: text("icon"),
    color: text("color"),
    isFinal: boolean("is_final").default(false).notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("column_projectId_idx").on(table.projectId)],
);

export const workflowStatusTable = pgTable(
  "workflow_status",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    scope: text("scope").notNull(), // 'workspace' | 'project'
    workspaceId: text("workspace_id").references(() => workspaceTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    projectId: text("project_id").references(() => projectTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    type: text("type").notNull(), // 'epic', 'story', 'task', 'bug', 'change_request', 'uat_bug', 'other', 'subtask'
    name: text("name").notNull(),
    category: text("category").notNull(), // 'todo', 'in_progress', 'done'
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("wf_status_workspace_idx").on(table.workspaceId),
    index("wf_status_project_idx").on(table.projectId),
  ],
);

export const workflow_status = workflowStatusTable;

export const workflowRuleTable = pgTable(
  "workflow_rule",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    integrationType: text("integration_type").notNull(),
    eventType: text("event_type").notNull(),
    columnId: text("column_id").references(() => columnTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    statusId: text("status_id").references(() => workflowStatusTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("workflow_rule_projectId_idx").on(table.projectId)],
);

export const taskTable = pgTable(
  "task",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    position: integer("position").default(0),
    number: integer("number").default(1),
    userId: text("assignee_id").references(() => userTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    reporterId: text("reporter_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").notNull().default("to-do"),
    columnId: text("column_id").references(() => columnTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    statusId: text("status_id").references(() => workflowStatusTable.id, {
      onDelete: "restrict",
      onUpdate: "cascade",
    }),
    priority: text("priority").default("low"),
    startDate: timestamp("start_date", { mode: "date" }),
    dueDate: timestamp("due_date", { mode: "date" }),
    type: text("type").notNull().default("task"),
    parentId: text("parent_id").references((): AnyPgColumn => taskTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    sprintId: text("sprint_id").references(() => sprintTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    estimatedTime: integer("estimated_time"),
    progress: integer("progress").default(0),
    isDeleted: boolean("is_deleted").notNull().default(false),
    deletedAt: timestamp("deleted_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("task_projectId_idx").on(table.projectId),
    index("task_dueDate_idx").on(table.dueDate),
    index("task_parentId_idx").on(table.parentId),
    unique("task_project_number_unique").on(table.projectId, table.number),
  ],
);

export const taskFollowerTable = pgTable(
  "task_follower",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.userId] }),
    index("task_follower_taskId_idx").on(table.taskId),
    index("task_follower_userId_idx").on(table.userId),
  ],
);

export const taskReminderSentTable = pgTable(
  "task_reminder_sent",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    reminderType: text("reminder_type").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("task_reminder_sent_taskId_idx").on(table.taskId),
    unique("task_reminder_sent_task_type_unique").on(
      table.taskId,
      table.reminderType,
    ),
  ],
);

export const timeEntryTable = pgTable(
  "time_entry",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    description: text("description"),
    startTime: timestamp("start_time", { mode: "date" }).notNull(),
    endTime: timestamp("end_time", { mode: "date" }),
    duration: integer("duration").default(0),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("time_entry_taskId_idx").on(table.taskId),
    index("time_entry_userId_idx").on(table.userId),
    index("time_entry_startTime_idx").on(table.startTime),
  ],
);

export const timeLogMonitoringPolicyTable = pgTable(
  "time_log_monitoring_policy",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    timezone: text("timezone").notNull(),
    workingDays: jsonb("working_days").$type<number[]>().notNull(),
    requiredMinutesPerDay: integer("required_minutes_per_day").notNull(),
    allowedVarianceMinutes: integer("allowed_variance_minutes")
      .default(15)
      .notNull(),
    overLoggedThresholdMinutes: integer("over_logged_threshold_minutes")
      .default(120)
      .notNull(),
    maxEntryMinutes: integer("max_entry_minutes").default(720).notNull(),
    submissionDeadlineTime: text("submission_deadline_time")
      .default("10:00")
      .notNull(),
    submissionGraceDays: integer("submission_grace_days").default(1).notNull(),
    selfViewEnabled: boolean("self_view_enabled").default(true).notNull(),
    isEnabled: boolean("is_enabled").default(true).notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdByUserId: text("created_by_user_id").references(() => userTable.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("time_log_policy_workspace_effective_idx").on(
      table.workspaceId,
      table.effectiveFrom,
      table.effectiveTo,
    ),
    check(
      "time_log_policy_required_minutes_check",
      sql`${table.requiredMinutesPerDay} >= 0`,
    ),
    check(
      "time_log_policy_variance_check",
      sql`${table.allowedVarianceMinutes} >= 0`,
    ),
    check("time_log_policy_max_entry_check", sql`${table.maxEntryMinutes} > 0`),
    check(
      "time_log_policy_effective_range_check",
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

export const timeLogMonitoringIgnoreTable = pgTable(
  "time_log_monitoring_ignore",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    createdByUserId: text("created_by_user_id").references(() => userTable.id, {
      onDelete: "set null",
    }),
    endedByUserId: text("ended_by_user_id").references(() => userTable.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("time_log_ignore_workspace_user_effective_idx").on(
      table.workspaceId,
      table.userId,
      table.effectiveFrom,
      table.effectiveTo,
    ),
    check(
      "time_log_ignore_effective_range_check",
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

export const timeLogDailySummaryTable = pgTable(
  "time_log_daily_summary",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    policyId: text("policy_id")
      .notNull()
      .references(() => timeLogMonitoringPolicyTable.id, {
        onDelete: "restrict",
      }),
    localDate: date("local_date", { mode: "string" }).notNull(),
    expectedMinutes: integer("expected_minutes").default(0).notNull(),
    loggedMinutes: integer("logged_minutes").default(0).notNull(),
    gapMinutes: integer("gap_minutes").default(0).notNull(),
    entriesCount: integer("entries_count").default(0).notNull(),
    status: text("status").notNull(),
    flags: jsonb("flags").$type<string[]>().default([]).notNull(),
    firstLogAt: timestamp("first_log_at", {
      mode: "date",
      withTimezone: true,
    }),
    lastLogAt: timestamp("last_log_at", {
      mode: "date",
      withTimezone: true,
    }),
    lastEntryCreatedAt: timestamp("last_entry_created_at", {
      mode: "date",
      withTimezone: true,
    }),
    isFinalized: boolean("is_finalized").default(false).notNull(),
    evaluatedAt: timestamp("evaluated_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    finalizedAt: timestamp("finalized_at", {
      mode: "date",
      withTimezone: true,
    }),
    calculationVersion: integer("calculation_version").default(1).notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("time_log_daily_summary_workspace_user_date_uidx").on(
      table.workspaceId,
      table.userId,
      table.localDate,
    ),
    index("time_log_daily_summary_workspace_date_status_idx").on(
      table.workspaceId,
      table.localDate,
      table.status,
    ),
  ],
);

export const timeLogMonitoringRunTable = pgTable(
  "time_log_monitoring_run",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    triggerType: text("trigger_type").notNull(),
    fromDate: date("from_date", { mode: "string" }).notNull(),
    toDate: date("to_date", { mode: "string" }).notNull(),
    status: text("status").default("pending").notNull(),
    requestedByUserId: text("requested_by_user_id").references(
      () => userTable.id,
      { onDelete: "set null" },
    ),
    processedUsers: integer("processed_users").default(0).notNull(),
    processedDays: integer("processed_days").default(0).notNull(),
    lastError: text("last_error"),
    lockedBy: text("locked_by"),
    lockedAt: timestamp("locked_at", { mode: "date", withTimezone: true }),
    startedAt: timestamp("started_at", { mode: "date", withTimezone: true }),
    completedAt: timestamp("completed_at", {
      mode: "date",
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("time_log_monitoring_run_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    uniqueIndex("time_log_monitoring_run_workspace_active_uidx")
      .on(table.workspaceId)
      .where(sql`${table.status} IN ('pending', 'processing')`),
    check(
      "time_log_monitoring_run_range_check",
      sql`${table.toDate} >= ${table.fromDate}`,
    ),
  ],
);

export const activityTable = pgTable(
  "activity",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    type: text("type").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    content: text("content"),
    eventData: jsonb("event_data"),
    externalUserName: text("external_user_name"),
    externalUserAvatar: text("external_user_avatar"),
    externalSource: text("external_source"),
    externalUrl: text("external_url"),
  },
  (table) => [
    index("activity_task_id_idx").on(table.taskId),
    unique("activity_task_external_source_external_url_unique").on(
      table.taskId,
      table.externalSource,
      table.externalUrl,
    ),
  ],
);

export const assetTable = pgTable(
  "asset",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    taskId: text("task_id").references(() => taskTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    activityId: text("activity_id").references(() => activityTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    objectKey: text("object_key").notNull().unique(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    kind: text("kind").notNull().default("image"),
    surface: text("surface").notNull().default("description"),
    createdBy: text("created_by").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("asset_workspaceId_idx").on(table.workspaceId),
    index("asset_projectId_idx").on(table.projectId),
    index("asset_taskId_idx").on(table.taskId),
    index("asset_activityId_idx").on(table.activityId),
  ],
);

export const labelTable = pgTable(
  "label",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    name: text("name").notNull(),
    color: text("color").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    taskId: text("task_id").references(() => taskTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    workspaceId: text("workspace_id").references(() => workspaceTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
  },
  (table) => [
    index("label_task_id_idx").on(table.taskId),
    index("label_workspace_id_idx").on(table.workspaceId),
    unique("label_task_name_unique").on(table.taskId, table.name),
    uniqueIndex("label_workspace_name_unique")
      .on(table.workspaceId, table.name)
      .where(sql`${table.taskId} is null`),
  ],
);

export const notificationTable = pgTable("notification", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => userTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
  title: text("title"),
  content: text("content"),
  type: text("type").notNull().default("info"),
  eventData: jsonb("event_data"),
  isRead: boolean("is_read").default(false),
  resourceId: text("resource_id"),
  resourceType: text("resource_type"),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const userNotificationPreferenceTable = pgTable(
  "user_notification_preference",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    emailEnabled: boolean("email_enabled").default(false).notNull(),
    ntfyEnabled: boolean("ntfy_enabled").default(false).notNull(),
    ntfyServerUrl: text("ntfy_server_url"),
    ntfyTopic: text("ntfy_topic"),
    ntfyToken: text("ntfy_token"),
    gotifyEnabled: boolean("gotify_enabled").default(false).notNull(),
    gotifyServerUrl: text("gotify_server_url"),
    gotifyToken: text("gotify_token"),
    webhookEnabled: boolean("webhook_enabled").default(false).notNull(),
    webhookUrl: text("webhook_url"),
    webhookSecret: text("webhook_secret"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
);

export const userNotificationWorkspaceRuleTable = pgTable(
  "user_notification_workspace_rule",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    isActive: boolean("is_active").default(true).notNull(),
    emailEnabled: boolean("email_enabled").default(false).notNull(),
    ntfyEnabled: boolean("ntfy_enabled").default(false).notNull(),
    gotifyEnabled: boolean("gotify_enabled").default(false).notNull(),
    webhookEnabled: boolean("webhook_enabled").default(false).notNull(),
    projectMode: text("project_mode").default("all").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("user_notification_workspace_rule_userId_idx").on(table.userId),
    index("user_notification_workspace_rule_workspaceId_idx").on(
      table.workspaceId,
    ),
    unique("user_notification_workspace_rule_user_workspace_unique").on(
      table.userId,
      table.workspaceId,
    ),
    unique("user_notification_workspace_rule_workspace_id_id_unique").on(
      table.workspaceId,
      table.id,
    ),
  ],
);

export const userNotificationWorkspaceProjectTable = pgTable(
  "user_notification_workspace_project",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    workspaceRuleId: text("workspace_rule_id").notNull(),
    projectId: text("project_id").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.workspaceRuleId],
      foreignColumns: [
        userNotificationWorkspaceRuleTable.workspaceId,
        userNotificationWorkspaceRuleTable.id,
      ],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projectTable.workspaceId, projectTable.id],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("user_notification_workspace_project_ruleId_idx").on(
      table.workspaceRuleId,
    ),
    index("user_notification_workspace_project_projectId_idx").on(
      table.projectId,
    ),
    unique("user_notification_workspace_project_rule_project_unique").on(
      table.workspaceRuleId,
      table.projectId,
    ),
  ],
);

export const githubIntegrationTable = pgTable("github_integration", {
  id: text("id")
    .$defaultFn(() => createId())
    .primaryKey(),
  projectId: text("project_id")
    .notNull()
    .references(() => projectTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    })
    .unique(),
  repositoryOwner: text("repository_owner").notNull(),
  repositoryName: text("repository_name").notNull(),
  installationId: integer("installation_id"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const integrationTable = pgTable(
  "integration",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projectTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    type: text("type").notNull(),
    config: text("config").notNull(),
    isActive: boolean("is_active").default(true),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("integration_projectId_idx").on(table.projectId),
    index("integration_type_idx").on(table.type),
    unique("integration_project_type_unique").on(table.projectId, table.type),
  ],
);

export const externalLinkTable = pgTable(
  "external_link",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    integrationId: text("integration_id")
      .notNull()
      .references(() => integrationTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    resourceType: text("resource_type").notNull(),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    title: text("title"),
    metadata: text("metadata"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("external_link_taskId_idx").on(table.taskId),
    index("external_link_integrationId_idx").on(table.integrationId),
    index("external_link_externalId_idx").on(table.externalId),
    index("external_link_resourceType_idx").on(table.resourceType),
  ],
);

export const jiraUserCredentialTable = pgTable(
  "jira_user_credential",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    siteUrl: text("site_url").notNull(),
    jiraEmail: text("jira_email").notNull(),
    apiTokenEncrypted: text("api_token_encrypted").notNull(),
    jiraAccountId: text("jira_account_id"),
    // Jira account display name resolved from GET /myself, shown in the UI
    // ("Connected as <displayName>"). Populated by the worker on validation.
    displayName: text("display_name"),
    isValid: boolean("is_valid").default(false).notNull(),
    lastValidatedAt: timestamp("last_validated_at", { mode: "date" }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("jira_user_credential_userId_idx").on(table.userId),
    unique("jira_user_credential_user_site_unique").on(
      table.userId,
      table.siteUrl,
    ),
  ],
);

export const jiraSyncOutboxTable = pgTable(
  "jira_sync_outbox",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    // Nullable: credential-scoped operations (e.g. validate_credential) are
    // not tied to a project integration or a specific task.
    integrationId: text("integration_id").references(
      () => integrationTable.id,
      {
        onDelete: "cascade",
        onUpdate: "cascade",
      },
    ),
    taskId: text("task_id").references(() => taskTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    actorUserId: text("actor_user_id").references(() => userTable.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    operation: text("operation").notNull(),
    payload: jsonb("payload").notNull().default({}),
    dedupeKey: text("dedupe_key"),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(6),
    nextRetryAt: timestamp("next_retry_at", { mode: "date" }),
    lastError: text("last_error"),
    lockedBy: text("locked_by"),
    lockedAt: timestamp("locked_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("jira_sync_outbox_status_nextRetryAt_idx").on(
      table.status,
      table.nextRetryAt,
    ),
    index("jira_sync_outbox_taskId_idx").on(table.taskId),
    index("jira_sync_outbox_integrationId_idx").on(table.integrationId),
    index("jira_sync_outbox_dedupeKey_idx").on(table.dedupeKey),
  ],
);

/**
 * Ephemeral request/reply queue for interactive Jira lookups (project and
 * issue-type pickers). The API enqueues a request; the worker (which is the
 * only component allowed to reach Jira) claims it, calls Jira, and writes the
 * result back. The browser polls the result. This avoids any inbound
 * API → worker connection, which matters when the worker runs behind NAT.
 *
 * Rows are short-lived and pruned by TTL; they are not part of the durable
 * sync outbox.
 */
export const jiraLookupRequestTable = pgTable(
  "jira_lookup_request",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    credentialId: text("credential_id")
      .notNull()
      .references(() => jiraUserCredentialTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    // "projects" | "issue_types"
    type: text("type").notNull(),
    // Only set for issue_types lookups.
    projectKey: text("project_key"),
    // "pending" | "done" | "error"
    status: text("status").notNull().default("pending"),
    result: jsonb("result"),
    error: text("error"),
    lockedBy: text("locked_by"),
    lockedAt: timestamp("locked_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("jira_lookup_request_status_createdAt_idx").on(
      table.status,
      table.createdAt,
    ),
    index("jira_lookup_request_userId_idx").on(table.userId),
  ],
);

export const commentTable = pgTable(
  "comment",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("comment_task_idx").on(table.taskId),
    index("comment_user_idx").on(table.userId),
  ],
);

export const taskRelationTable = pgTable(
  "task_relation",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    sourceTaskId: text("source_task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    targetTaskId: text("target_task_id")
      .notNull()
      .references(() => taskTable.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    relationType: text("relation_type").notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => [
    index("task_relation_source_idx").on(table.sourceTaskId),
    index("task_relation_target_idx").on(table.targetTaskId),
  ],
);

export const apikeyTable = pgTable(
  "apikey",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    configId: text("config_id").default("default").notNull(),
    name: text("name"),
    start: text("start"),
    referenceId: text("reference_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    prefix: text("prefix"),
    key: text("key").notNull(),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "cascade",
    }),
    refillInterval: integer("refill_interval"),
    refillAmount: integer("refill_amount"),
    lastRefillAt: timestamp("last_refill_at", { mode: "date" }),
    enabled: boolean("enabled").default(true),
    rateLimitEnabled: boolean("rate_limit_enabled").default(true),
    rateLimitTimeWindow: integer("rate_limit_time_window").default(86400000),
    rateLimitMax: integer("rate_limit_max").default(10),
    requestCount: integer("request_count").default(0),
    remaining: integer("remaining"),
    lastRequest: timestamp("last_request", { mode: "date" }),
    expiresAt: timestamp("expires_at", { mode: "date" }),
    createdAt: timestamp("created_at", { mode: "date" }).notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull(),
    permissions: text("permissions"),
    metadata: text("metadata"),
  },
  (table) => [
    index("apikey_configId_idx").on(table.configId),
    index("apikey_key_idx").on(table.key),
    index("apikey_referenceId_idx").on(table.referenceId),
    index("apikey_userId_idx").on(table.userId),
  ],
);

export const deviceCodeTable = pgTable(
  "device_code",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    deviceCode: text("device_code").notNull(),
    userCode: text("user_code").notNull(),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "cascade",
      onUpdate: "cascade",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
    status: text("status").notNull(),
    lastPolledAt: timestamp("last_polled_at", { mode: "date" }),
    pollingInterval: integer("polling_interval"),
    clientId: text("client_id"),
    scope: text("scope"),
  },
  (table) => [
    uniqueIndex("device_code_device_code_uidx").on(table.deviceCode),
    uniqueIndex("device_code_user_code_uidx").on(table.userCode),
    index("device_code_user_id_idx").on(table.userId),
  ],
);

// Auth-schema compatible aliases in schema.ts
export const user = userTable;
export const session = sessionTable;
export const account = accountTable;
export const verification = verificationTable;
export const workspace = workspaceTable;
export const team = teamTable;
export const teamMember = teamMemberTable;
export const workspace_member = workspaceUserTable;
export const invitation = invitationTable;
export const apikey = apikeyTable;
export const deviceCode = deviceCodeTable;

// Auth-schema compatible relation exports in schema.ts
export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
  teamMembers: many(teamMember),
  workspace_members: many(workspace_member),
  invitations: many(invitation),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

export const workspaceRelations = relations(workspace, ({ many }) => ({
  teams: many(team),
  workspace_members: many(workspace_member),
  invitations: many(invitation),
}));

export const teamRelations = relations(team, ({ one, many }) => ({
  workspace: one(workspace, {
    fields: [team.workspaceId],
    references: [workspace.id],
  }),
  teamMembers: many(teamMember),
}));

export const teamMemberRelations = relations(teamMember, ({ one }) => ({
  team: one(team, {
    fields: [teamMember.teamId],
    references: [team.id],
  }),
  user: one(user, {
    fields: [teamMember.userId],
    references: [user.id],
  }),
}));

export const workspace_memberRelations = relations(
  workspace_member,
  ({ one }) => ({
    workspace: one(workspace, {
      fields: [workspace_member.workspaceId],
      references: [workspace.id],
    }),
    user: one(user, {
      fields: [workspace_member.userId],
      references: [user.id],
    }),
  }),
);

export const invitationRelations = relations(invitation, ({ one }) => ({
  workspace: one(workspace, {
    fields: [invitation.workspaceId],
    references: [workspace.id],
  }),
  user: one(user, {
    fields: [invitation.inviterId],
    references: [user.id],
  }),
}));

export const auditLogTable = pgTable(
  "audit_log",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id").references(() => workspaceTable.id, {
      onDelete: "cascade",
    }),
    workspaceName: text("workspace_name"),
    projectId: text("project_id").references(() => projectTable.id, {
      onDelete: "set null",
    }),
    projectName: text("project_name"),
    userId: text("user_id").references(() => userTable.id, {
      onDelete: "set null",
    }),
    userName: text("user_name"),
    userEmail: text("user_email"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    entityName: text("entity_name"),
    changes: jsonb("changes"),
    snapshot: jsonb("snapshot"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
  },
  (table) => [
    index("audit_log_workspace_id_created_at_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
    index("audit_log_project_id_created_at_idx").on(
      table.projectId,
      table.createdAt,
    ),
    index("audit_log_user_id_created_at_idx").on(table.userId, table.createdAt),
    index("audit_log_entity_type_entity_id_idx").on(
      table.entityType,
      table.entityId,
    ),
  ],
);

export const audit_log = auditLogTable;

// ============================================================================
// ATTENDANCE MODULE
// ============================================================================

export const attendanceSourceTable = pgTable(
  "attendance_source",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").notNull(),
    baseUrl: text("base_url").notNull(),
    authType: text("auth_type").notNull(),
    credentialEncrypted: text("credential_encrypted"),
    timezone: text("timezone").notNull().default("Asia/Ho_Chi_Minh"),
    aggregationStrategy: text("aggregation_strategy")
      .notNull()
      .default("first_last_boundary"),
    syncIntervalMinutes: integer("sync_interval_minutes")
      .notNull()
      .default(30),
    isActive: boolean("is_active").notNull().default(true),
    cursor: text("cursor"),
    lastSuccessAt: timestamp("last_success_at", {
      mode: "date",
      withTimezone: true,
    }),
    lastErrorAt: timestamp("last_error_at", {
      mode: "date",
      withTimezone: true,
    }),
    nextSyncAt: timestamp("next_sync_at", {
      mode: "date",
      withTimezone: true,
    }),
    lockedBy: text("locked_by"),
    lockedAt: timestamp("locked_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("attendance_source_workspace_type_name_unique").on(
      table.workspaceId,
      table.type,
      table.name,
    ),
    index("attendance_source_workspace_idx").on(table.workspaceId),
    index("attendance_source_next_sync_idx").on(table.nextSyncAt),
  ],
);

export const attendanceSyncRunTable = pgTable(
  "attendance_sync_run",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => attendanceSourceTable.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    requestedByUserId: text("requested_by_user_id").references(
      () => userTable.id,
      { onDelete: "set null" },
    ),
    status: text("status").notNull().default("queued"),
    cursorBefore: text("cursor_before"),
    cursorAfter: text("cursor_after"),
    archiveName: text("archive_name"),
    archiveSha256: text("archive_sha256"),
    archiveSizeBytes: integer("archive_size_bytes"),
    uncompressedSizeBytes: integer("uncompressed_size_bytes"),
    extractedManifest: jsonb("extracted_manifest"),
    maxEventTime: timestamp("max_event_time", {
      mode: "date",
      withTimezone: true,
    }),
    deviceUsersSeen: integer("device_users_seen").default(0).notNull(),
    eventsSeen: integer("events_seen").default(0).notNull(),
    eventsInserted: integer("events_inserted").default(0).notNull(),
    eventsSkipped: integer("events_skipped").default(0).notNull(),
    eventsError: integer("events_error").default(0).notNull(),
    summariesRecomputed: integer("summaries_recomputed").default(0).notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextRetryAt: timestamp("next_retry_at", {
      mode: "date",
      withTimezone: true,
    }),
    lastError: text("last_error"),
    startedAt: timestamp("started_at", { mode: "date", withTimezone: true }),
    finishedAt: timestamp("finished_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("attendance_sync_run_source_status_created_idx").on(
      table.sourceId,
      table.status,
      table.createdAt,
    ),
    index("attendance_sync_run_status_retry_idx").on(
      table.status,
      table.nextRetryAt,
    ),
    index("attendance_sync_run_workspace_created_idx").on(
      table.workspaceId,
      table.createdAt,
    ),
  ],
);

export const attendanceDeviceUserTable = pgTable(
  "attendance_device_user",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => attendanceSourceTable.id, { onDelete: "cascade" }),
    userNamespace: text("user_namespace").notNull().default("default"),
    externalUserId: text("external_user_id").notNull(),
    displayName: text("display_name"),
    employeeCode: text("employee_code"),
    enrollName: text("enroll_name"),
    calledName: text("called_name"),
    sourceDepartmentId: text("source_department_id"),
    sourceScheduleId: text("source_schedule_id"),
    firstSeenAt: timestamp("first_seen_at", {
      mode: "date",
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
    lastSeenAt: timestamp("last_seen_at", {
      mode: "date",
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("attendance_device_user_source_namespace_external_unique").on(
      table.sourceId,
      table.userNamespace,
      table.externalUserId,
    ),
    index("attendance_device_user_workspace_idx").on(table.workspaceId),
    index("attendance_device_user_source_idx").on(table.sourceId),
  ],
);

export const attendanceUserMappingTable = pgTable(
  "attendance_user_mapping",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    deviceUserId: text("device_user_id")
      .notNull()
      .references(() => attendanceDeviceUserTable.id, { onDelete: "cascade" })
      .unique(),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    mappedByUserId: text("mapped_by_user_id").references(() => userTable.id, {
      onDelete: "set null",
    }),
    matchMethod: text("match_method").notNull(),
    matchScore: integer("match_score"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("attendance_user_mapping_workspace_idx").on(table.workspaceId),
    index("attendance_user_mapping_user_idx").on(table.userId),
  ],
);

export const attendanceEventTable = pgTable(
  "attendance_event",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    sourceId: text("source_id")
      .notNull()
      .references(() => attendanceSourceTable.id, { onDelete: "cascade" }),
    deviceUserId: text("device_user_id")
      .notNull()
      .references(() => attendanceDeviceUserTable.id, { onDelete: "cascade" }),
    resolvedUserId: text("resolved_user_id").references(() => userTable.id, {
      onDelete: "set null",
    }),
    sourceEventId: text("source_event_id"),
    fingerprint: text("fingerprint").notNull(),
    occurredAt: timestamp("occurred_at", {
      mode: "date",
      withTimezone: true,
    }).notNull(),
    eventType: text("event_type").notNull(),
    originType: text("origin_type"),
    newType: text("new_type"),
    verificationMethod: text("verification_method"),
    workCode: text("work_code"),
    deviceKey: text("device_key").notNull(),
    sourceFile: text("source_file"),
    sourceRow: integer("source_row"),
    rawPayload: jsonb("raw_payload"),
    syncRunId: text("sync_run_id")
      .notNull()
      .references(() => attendanceSyncRunTable.id, { onDelete: "cascade" }),
    importedAt: timestamp("imported_at", {
      mode: "date",
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("attendance_event_source_fingerprint_unique").on(
      table.sourceId,
      table.fingerprint,
    ),
    index("attendance_event_workspace_idx").on(table.workspaceId),
    index("attendance_event_device_user_idx").on(table.deviceUserId),
    index("attendance_event_resolved_user_idx").on(table.resolvedUserId),
    index("attendance_event_occurred_at_idx").on(table.occurredAt),
    index("attendance_event_sync_run_idx").on(table.syncRunId),
  ],
);

export const attendancePolicyTable = pgTable(
  "attendance_policy",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    teamId: text("team_id").references(() => teamTable.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    timezone: text("timezone").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    graceMinutes: integer("grace_minutes").notNull().default(0),
    expectedBreakMinutes: integer("expected_break_minutes")
      .notNull()
      .default(0),
    workingDays: jsonb("working_days").$type<number[]>().notNull(),
    effectiveFrom: text("effective_from"),
    effectiveTo: text("effective_to"),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("attendance_policy_workspace_idx").on(table.workspaceId),
    index("attendance_policy_team_idx").on(table.teamId),
    index("attendance_policy_effective_idx").on(
      table.effectiveFrom,
      table.effectiveTo,
    ),
  ],
);

export const attendanceDailySummaryTable = pgTable(
  "attendance_daily_summary",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    attendanceDate: text("attendance_date").notNull(),
    policyId: text("policy_id").references(() => attendancePolicyTable.id, {
      onDelete: "set null",
    }),
    firstClockIn: timestamp("first_clock_in", {
      mode: "date",
      withTimezone: true,
    }),
    lastClockOut: timestamp("last_clock_out", {
      mode: "date",
      withTimezone: true,
    }),
    workMinutes: integer("work_minutes").default(0).notNull(),
    breakMinutes: integer("break_minutes").default(0).notNull(),
    eventCount: integer("event_count").default(0).notNull(),
    primaryStatus: text("primary_status").notNull(),
    flags: jsonb("flags").$type<string[]>().default([]).notNull(),
    workMode: text("work_mode"),
    appliedAdjustmentId: text("applied_adjustment_id"),
    calculationVersion: integer("calculation_version").default(1).notNull(),
    computedAt: timestamp("computed_at", {
      mode: "date",
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("attendance_daily_summary_workspace_user_date_unique").on(
      table.workspaceId,
      table.userId,
      table.attendanceDate,
    ),
    index("attendance_daily_summary_workspace_date_idx").on(
      table.workspaceId,
      table.attendanceDate,
    ),
    index("attendance_daily_summary_user_date_idx").on(
      table.userId,
      table.attendanceDate,
    ),
  ],
);

export const attendanceAdjustmentRequestTable = pgTable(
  "attendance_adjustment_request",
  {
    id: text("id")
      .$defaultFn(() => createId())
      .primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaceTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => userTable.id, { onDelete: "cascade" }),
    attendanceDate: text("attendance_date").notNull(),
    type: text("type").notNull(),
    proposedClockIn: timestamp("proposed_clock_in", {
      mode: "date",
      withTimezone: true,
    }),
    proposedClockOut: timestamp("proposed_clock_out", {
      mode: "date",
      withTimezone: true,
    }),
    proposedWorkMode: text("proposed_work_mode"),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    reviewedByUserId: text("reviewed_by_user_id").references(
      () => userTable.id,
      { onDelete: "set null" },
    ),
    reviewNote: text("review_note"),
    reviewedAt: timestamp("reviewed_at", {
      mode: "date",
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("attendance_adjustment_workspace_idx").on(table.workspaceId),
    index("attendance_adjustment_user_idx").on(table.userId),
    index("attendance_adjustment_status_idx").on(table.status),
    index("attendance_adjustment_date_idx").on(table.attendanceDate),
  ],
);
