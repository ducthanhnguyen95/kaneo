CREATE TABLE "jira_lookup_request" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"credential_id" text NOT NULL,
	"type" text NOT NULL,
	"project_key" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"result" jsonb,
	"error" text,
	"locked_by" text,
	"locked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jira_lookup_request" ADD CONSTRAINT "jira_lookup_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "jira_lookup_request" ADD CONSTRAINT "jira_lookup_request_credential_id_jira_user_credential_id_fk" FOREIGN KEY ("credential_id") REFERENCES "public"."jira_user_credential"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jira_lookup_request_status_createdAt_idx" ON "jira_lookup_request" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jira_lookup_request_userId_idx" ON "jira_lookup_request" USING btree ("user_id");