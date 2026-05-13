ALTER TABLE "task" ADD COLUMN "estimated_time" integer;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "progress" integer DEFAULT 0;