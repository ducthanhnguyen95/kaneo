ALTER TABLE "task" ADD COLUMN IF NOT EXISTS "sprint_id" text;--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT IF EXISTS "task_sprint_id_sprint_id_fk";--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_sprint_id_sprint_id_fk" FOREIGN KEY ("sprint_id") REFERENCES "public"."sprint"("id") ON DELETE set null ON UPDATE cascade;