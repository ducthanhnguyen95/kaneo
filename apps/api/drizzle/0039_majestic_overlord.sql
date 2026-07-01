CREATE TABLE "slack_reminder_setting" (
	"id" text PRIMARY KEY NOT NULL,
	"due_date_reminder_time" text DEFAULT '00:05' NOT NULL,
	"due_date_reminder_days" integer DEFAULT 3 NOT NULL,
	"overdue_warning_time" text DEFAULT '06:00' NOT NULL,
	"overdue_warning_days" integer DEFAULT 1 NOT NULL,
	"daily_digest_time" text DEFAULT '09:00' NOT NULL,
	"daily_digest_days_of_week" jsonb DEFAULT '[1,2,3,4,5]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "slack_reminder_setting_id" text;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_slack_reminder_setting_id_slack_reminder_setting_id_fk" FOREIGN KEY ("slack_reminder_setting_id") REFERENCES "public"."slack_reminder_setting"("id") ON DELETE set null ON UPDATE no action;