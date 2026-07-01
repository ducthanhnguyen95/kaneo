ALTER TABLE "task" ADD COLUMN "type" text DEFAULT 'task' NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "parent_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_parent_id_task_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "task_parentId_idx" ON "task" USING btree ("parent_id");--> statement-breakpoint
UPDATE "task" t SET "parent_id" = tr.source_task_id, "type" = 'subtask' FROM "task_relation" tr WHERE tr.target_task_id = t.id AND tr.relation_type = 'subtask';--> statement-breakpoint
DELETE FROM "task_relation" WHERE relation_type = 'subtask';