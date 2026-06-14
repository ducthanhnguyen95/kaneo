ALTER TABLE "jira_sync_outbox" ALTER COLUMN "integration_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "jira_sync_outbox" ALTER COLUMN "task_id" DROP NOT NULL;