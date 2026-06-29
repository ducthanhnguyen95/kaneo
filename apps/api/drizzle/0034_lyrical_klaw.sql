CREATE TABLE "jira_sync_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"integration_id" text NOT NULL,
	"task_id" text NOT NULL,
	"actor_user_id" text,
	"operation" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dedupe_key" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 6 NOT NULL,
	"next_retry_at" timestamp,
	"last_error" text,
	"locked_by" text,
	"locked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jira_user_credential" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"site_url" text NOT NULL,
	"jira_email" text NOT NULL,
	"api_token_encrypted" text NOT NULL,
	"jira_account_id" text,
	"is_valid" boolean DEFAULT false NOT NULL,
	"last_validated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "jira_user_credential_user_site_unique" UNIQUE("user_id","site_url")
);
--> statement-breakpoint
ALTER TABLE "jira_sync_outbox" ADD CONSTRAINT "jira_sync_outbox_integration_id_integration_id_fk" FOREIGN KEY ("integration_id") REFERENCES "public"."integration"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "jira_sync_outbox" ADD CONSTRAINT "jira_sync_outbox_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "jira_sync_outbox" ADD CONSTRAINT "jira_sync_outbox_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "jira_user_credential" ADD CONSTRAINT "jira_user_credential_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jira_sync_outbox_status_nextRetryAt_idx" ON "jira_sync_outbox" USING btree ("status","next_retry_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jira_sync_outbox_taskId_idx" ON "jira_sync_outbox" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jira_sync_outbox_integrationId_idx" ON "jira_sync_outbox" USING btree ("integration_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jira_sync_outbox_dedupeKey_idx" ON "jira_sync_outbox" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jira_user_credential_userId_idx" ON "jira_user_credential" USING btree ("user_id");