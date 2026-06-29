CREATE INDEX IF NOT EXISTS "time_entry_taskId_idx" ON "time_entry" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_entry_userId_idx" ON "time_entry" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "time_entry_startTime_idx" ON "time_entry" USING btree ("start_time");