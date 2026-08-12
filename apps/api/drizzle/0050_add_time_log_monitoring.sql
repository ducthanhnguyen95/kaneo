UPDATE "time_entry"
SET "duration" = FLOOR(EXTRACT(EPOCH FROM ("end_time" - "start_time")) / 60)
WHERE "end_time" IS NOT NULL
	AND "end_time" >= "start_time";
--> statement-breakpoint
CREATE TABLE "time_log_monitoring_policy" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"timezone" text NOT NULL,
	"working_days" jsonb NOT NULL,
	"required_minutes_per_day" integer NOT NULL,
	"allowed_variance_minutes" integer DEFAULT 15 NOT NULL,
	"over_logged_threshold_minutes" integer DEFAULT 120 NOT NULL,
	"max_entry_minutes" integer DEFAULT 720 NOT NULL,
	"submission_deadline_time" text DEFAULT '10:00' NOT NULL,
	"submission_grace_days" integer DEFAULT 1 NOT NULL,
	"self_view_enabled" boolean DEFAULT true NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_log_policy_required_minutes_check" CHECK ("required_minutes_per_day" >= 0),
	CONSTRAINT "time_log_policy_variance_check" CHECK ("allowed_variance_minutes" >= 0),
	CONSTRAINT "time_log_policy_max_entry_check" CHECK ("max_entry_minutes" > 0),
	CONSTRAINT "time_log_policy_effective_range_check" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);
--> statement-breakpoint
CREATE TABLE "time_log_monitoring_ignore" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"reason" text NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_by_user_id" text,
	"ended_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_log_ignore_effective_range_check" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);
--> statement-breakpoint
CREATE TABLE "time_log_daily_summary" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"policy_id" text NOT NULL,
	"local_date" date NOT NULL,
	"expected_minutes" integer DEFAULT 0 NOT NULL,
	"logged_minutes" integer DEFAULT 0 NOT NULL,
	"gap_minutes" integer DEFAULT 0 NOT NULL,
	"entries_count" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"first_log_at" timestamp with time zone,
	"last_log_at" timestamp with time zone,
	"last_entry_created_at" timestamp with time zone,
	"is_finalized" boolean DEFAULT false NOT NULL,
	"evaluated_at" timestamp with time zone NOT NULL,
	"finalized_at" timestamp with time zone,
	"calculation_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "time_log_monitoring_run" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"trigger_type" text NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by_user_id" text,
	"processed_users" integer DEFAULT 0 NOT NULL,
	"processed_days" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"locked_by" text,
	"locked_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_log_monitoring_run_range_check" CHECK ("to_date" >= "from_date")
);
--> statement-breakpoint
ALTER TABLE "time_log_monitoring_policy" ADD CONSTRAINT "time_log_monitoring_policy_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade;
ALTER TABLE "time_log_monitoring_policy" ADD CONSTRAINT "time_log_monitoring_policy_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null;
ALTER TABLE "time_log_monitoring_ignore" ADD CONSTRAINT "time_log_monitoring_ignore_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade;
ALTER TABLE "time_log_monitoring_ignore" ADD CONSTRAINT "time_log_monitoring_ignore_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade;
ALTER TABLE "time_log_monitoring_ignore" ADD CONSTRAINT "time_log_monitoring_ignore_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null;
ALTER TABLE "time_log_monitoring_ignore" ADD CONSTRAINT "time_log_monitoring_ignore_ended_by_user_id_user_id_fk" FOREIGN KEY ("ended_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null;
ALTER TABLE "time_log_daily_summary" ADD CONSTRAINT "time_log_daily_summary_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade;
ALTER TABLE "time_log_daily_summary" ADD CONSTRAINT "time_log_daily_summary_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade;
ALTER TABLE "time_log_daily_summary" ADD CONSTRAINT "time_log_daily_summary_policy_id_time_log_monitoring_policy_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."time_log_monitoring_policy"("id") ON DELETE restrict;
ALTER TABLE "time_log_monitoring_run" ADD CONSTRAINT "time_log_monitoring_run_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade;
ALTER TABLE "time_log_monitoring_run" ADD CONSTRAINT "time_log_monitoring_run_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX "time_log_policy_workspace_effective_idx" ON "time_log_monitoring_policy" ("workspace_id", "effective_from", "effective_to");
CREATE INDEX "time_log_ignore_workspace_user_effective_idx" ON "time_log_monitoring_ignore" ("workspace_id", "user_id", "effective_from", "effective_to");
CREATE UNIQUE INDEX "time_log_daily_summary_workspace_user_date_uidx" ON "time_log_daily_summary" ("workspace_id", "user_id", "local_date");
CREATE INDEX "time_log_daily_summary_workspace_date_status_idx" ON "time_log_daily_summary" ("workspace_id", "local_date", "status");
CREATE INDEX "time_log_monitoring_run_status_created_idx" ON "time_log_monitoring_run" ("status", "created_at");
CREATE UNIQUE INDEX "time_log_monitoring_run_workspace_active_uidx" ON "time_log_monitoring_run" ("workspace_id") WHERE "status" IN ('pending', 'processing');
