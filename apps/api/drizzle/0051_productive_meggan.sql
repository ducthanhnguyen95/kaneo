CREATE TABLE "attendance_adjustment_request" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"attendance_date" text NOT NULL,
	"type" text NOT NULL,
	"proposed_clock_in" timestamp with time zone,
	"proposed_clock_out" timestamp with time zone,
	"proposed_work_mode" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by_user_id" text,
	"review_note" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_daily_summary" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"attendance_date" text NOT NULL,
	"policy_id" text,
	"first_clock_in" timestamp with time zone,
	"last_clock_out" timestamp with time zone,
	"work_minutes" integer DEFAULT 0 NOT NULL,
	"break_minutes" integer DEFAULT 0 NOT NULL,
	"event_count" integer DEFAULT 0 NOT NULL,
	"primary_status" text NOT NULL,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"work_mode" text,
	"applied_adjustment_id" text,
	"calculation_version" integer DEFAULT 1 NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_daily_summary_workspace_user_date_unique" UNIQUE("workspace_id","user_id","attendance_date")
);
--> statement-breakpoint
CREATE TABLE "attendance_device_user" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"source_id" text NOT NULL,
	"user_namespace" text DEFAULT 'default' NOT NULL,
	"external_user_id" text NOT NULL,
	"display_name" text,
	"employee_code" text,
	"enroll_name" text,
	"called_name" text,
	"source_department_id" text,
	"source_schedule_id" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_device_user_source_namespace_external_unique" UNIQUE("source_id","user_namespace","external_user_id")
);
--> statement-breakpoint
CREATE TABLE "attendance_event" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"source_id" text NOT NULL,
	"device_user_id" text NOT NULL,
	"resolved_user_id" text,
	"source_event_id" text,
	"fingerprint" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"event_type" text NOT NULL,
	"origin_type" text,
	"new_type" text,
	"verification_method" text,
	"work_code" text,
	"device_key" text NOT NULL,
	"source_file" text,
	"source_row" integer,
	"raw_payload" jsonb,
	"sync_run_id" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_event_source_fingerprint_unique" UNIQUE("source_id","fingerprint")
);
--> statement-breakpoint
CREATE TABLE "attendance_policy" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"team_id" text,
	"name" text NOT NULL,
	"timezone" text NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"grace_minutes" integer DEFAULT 0 NOT NULL,
	"expected_break_minutes" integer DEFAULT 0 NOT NULL,
	"working_days" jsonb NOT NULL,
	"effective_from" text,
	"effective_to" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_source" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"base_url" text NOT NULL,
	"auth_type" text NOT NULL,
	"credential_encrypted" text,
	"timezone" text DEFAULT 'Asia/Ho_Chi_Minh' NOT NULL,
	"aggregation_strategy" text DEFAULT 'first_last_boundary' NOT NULL,
	"sync_interval_minutes" integer DEFAULT 30 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"cursor" text,
	"last_success_at" timestamp with time zone,
	"last_error_at" timestamp with time zone,
	"next_sync_at" timestamp with time zone,
	"locked_by" text,
	"locked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_source_workspace_type_name_unique" UNIQUE("workspace_id","type","name")
);
--> statement-breakpoint
CREATE TABLE "attendance_sync_run" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"source_id" text NOT NULL,
	"trigger" text NOT NULL,
	"requested_by_user_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"cursor_before" text,
	"cursor_after" text,
	"archive_name" text,
	"archive_sha256" text,
	"archive_size_bytes" integer,
	"uncompressed_size_bytes" integer,
	"extracted_manifest" jsonb,
	"max_event_time" timestamp with time zone,
	"device_users_seen" integer DEFAULT 0 NOT NULL,
	"events_seen" integer DEFAULT 0 NOT NULL,
	"events_inserted" integer DEFAULT 0 NOT NULL,
	"events_skipped" integer DEFAULT 0 NOT NULL,
	"events_error" integer DEFAULT 0 NOT NULL,
	"summaries_recomputed" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_retry_at" timestamp with time zone,
	"last_error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_user_mapping" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"device_user_id" text NOT NULL,
	"user_id" text NOT NULL,
	"mapped_by_user_id" text,
	"match_method" text NOT NULL,
	"match_score" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_user_mapping_device_user_id_unique" UNIQUE("device_user_id")
);
--> statement-breakpoint
ALTER TABLE "attendance_adjustment_request" ADD CONSTRAINT "attendance_adjustment_request_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_adjustment_request" ADD CONSTRAINT "attendance_adjustment_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_adjustment_request" ADD CONSTRAINT "attendance_adjustment_request_reviewed_by_user_id_user_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_daily_summary" ADD CONSTRAINT "attendance_daily_summary_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_daily_summary" ADD CONSTRAINT "attendance_daily_summary_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_daily_summary" ADD CONSTRAINT "attendance_daily_summary_policy_id_attendance_policy_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."attendance_policy"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_device_user" ADD CONSTRAINT "attendance_device_user_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_device_user" ADD CONSTRAINT "attendance_device_user_source_id_attendance_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."attendance_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_source_id_attendance_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."attendance_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_device_user_id_attendance_device_user_id_fk" FOREIGN KEY ("device_user_id") REFERENCES "public"."attendance_device_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_resolved_user_id_user_id_fk" FOREIGN KEY ("resolved_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_sync_run_id_attendance_sync_run_id_fk" FOREIGN KEY ("sync_run_id") REFERENCES "public"."attendance_sync_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_policy" ADD CONSTRAINT "attendance_policy_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_policy" ADD CONSTRAINT "attendance_policy_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_source" ADD CONSTRAINT "attendance_source_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sync_run" ADD CONSTRAINT "attendance_sync_run_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sync_run" ADD CONSTRAINT "attendance_sync_run_source_id_attendance_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."attendance_source"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_sync_run" ADD CONSTRAINT "attendance_sync_run_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_user_mapping" ADD CONSTRAINT "attendance_user_mapping_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_user_mapping" ADD CONSTRAINT "attendance_user_mapping_device_user_id_attendance_device_user_id_fk" FOREIGN KEY ("device_user_id") REFERENCES "public"."attendance_device_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_user_mapping" ADD CONSTRAINT "attendance_user_mapping_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_user_mapping" ADD CONSTRAINT "attendance_user_mapping_mapped_by_user_id_user_id_fk" FOREIGN KEY ("mapped_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendance_adjustment_workspace_idx" ON "attendance_adjustment_request" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "attendance_adjustment_user_idx" ON "attendance_adjustment_request" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "attendance_adjustment_status_idx" ON "attendance_adjustment_request" USING btree ("status");--> statement-breakpoint
CREATE INDEX "attendance_adjustment_date_idx" ON "attendance_adjustment_request" USING btree ("attendance_date");--> statement-breakpoint
CREATE INDEX "attendance_daily_summary_workspace_date_idx" ON "attendance_daily_summary" USING btree ("workspace_id","attendance_date");--> statement-breakpoint
CREATE INDEX "attendance_daily_summary_user_date_idx" ON "attendance_daily_summary" USING btree ("user_id","attendance_date");--> statement-breakpoint
CREATE INDEX "attendance_device_user_workspace_idx" ON "attendance_device_user" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "attendance_device_user_source_idx" ON "attendance_device_user" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "attendance_event_workspace_idx" ON "attendance_event" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "attendance_event_device_user_idx" ON "attendance_event" USING btree ("device_user_id");--> statement-breakpoint
CREATE INDEX "attendance_event_resolved_user_idx" ON "attendance_event" USING btree ("resolved_user_id");--> statement-breakpoint
CREATE INDEX "attendance_event_occurred_at_idx" ON "attendance_event" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "attendance_event_sync_run_idx" ON "attendance_event" USING btree ("sync_run_id");--> statement-breakpoint
CREATE INDEX "attendance_policy_workspace_idx" ON "attendance_policy" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "attendance_policy_team_idx" ON "attendance_policy" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "attendance_policy_effective_idx" ON "attendance_policy" USING btree ("effective_from","effective_to");--> statement-breakpoint
CREATE INDEX "attendance_source_workspace_idx" ON "attendance_source" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "attendance_source_next_sync_idx" ON "attendance_source" USING btree ("next_sync_at");--> statement-breakpoint
CREATE INDEX "attendance_sync_run_source_status_created_idx" ON "attendance_sync_run" USING btree ("source_id","status","created_at");--> statement-breakpoint
CREATE INDEX "attendance_sync_run_status_retry_idx" ON "attendance_sync_run" USING btree ("status","next_retry_at");--> statement-breakpoint
CREATE INDEX "attendance_sync_run_workspace_created_idx" ON "attendance_sync_run" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "attendance_user_mapping_workspace_idx" ON "attendance_user_mapping" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "attendance_user_mapping_user_idx" ON "attendance_user_mapping" USING btree ("user_id");