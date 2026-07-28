ALTER TABLE "workflow_rule" ALTER COLUMN "column_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "status_id" text;--> statement-breakpoint
ALTER TABLE "workflow_rule" ADD COLUMN "status_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_status_id_workflow_status_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."workflow_status"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "workflow_rule" ADD CONSTRAINT "workflow_rule_status_id_workflow_status_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."workflow_status"("id") ON DELETE cascade ON UPDATE cascade;