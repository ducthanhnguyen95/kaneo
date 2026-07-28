CREATE TABLE "workflow_status" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"workspace_id" text,
	"project_id" text,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "apply_workflow_scheme" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ALTER COLUMN "apply_workflow_scheme" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "workflow_status" ADD CONSTRAINT "workflow_status_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "workflow_status" ADD CONSTRAINT "workflow_status_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "wf_status_workspace_idx" ON "workflow_status" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "wf_status_project_idx" ON "workflow_status" USING btree ("project_id");