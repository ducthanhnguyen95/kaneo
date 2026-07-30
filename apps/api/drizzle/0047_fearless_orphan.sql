ALTER TABLE "workflow_rule" ALTER COLUMN "column_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "status_id" text;--> statement-breakpoint
ALTER TABLE "workflow_rule" ADD COLUMN "status_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_status_id_workflow_status_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."workflow_status"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "workflow_rule" ADD CONSTRAINT "workflow_rule_status_id_workflow_status_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."workflow_status"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint

DELETE FROM "workflow_status" a
USING "workflow_status" b
WHERE a.id > b.id
  AND a.scope = b.scope
  AND (a.project_id = b.project_id OR (a.project_id IS NULL AND b.project_id IS NULL))
  AND (a.workspace_id = b.workspace_id OR (a.workspace_id IS NULL AND b.workspace_id IS NULL))
  AND a.type = b.type
  AND a.name = b.name;--> statement-breakpoint

INSERT INTO "workflow_status" (id, scope, workspace_id, project_id, type, name, category, position, created_at, updated_at)
SELECT
  'status_' || gen_random_uuid(),
  'workspace',
  ws.id,
  NULL,
  t.type,
  s.name,
  s.category,
  s.position,
  now(),
  now()
FROM "workspace" ws
CROSS JOIN (
  VALUES
    ('epic'), ('story'), ('task'), ('bug'),
    ('change_request'), ('uat_bug'), ('other'), ('subtask')
) AS t(type)
CROSS JOIN (
  VALUES
    ('To Do', 'todo', 0),
    ('In Progress', 'in_progress', 1),
    ('Done', 'done', 2)
) AS s(name, category, position)
WHERE NOT EXISTS (
  SELECT 1 FROM "workflow_status" existing
  WHERE existing.scope = 'workspace'
    AND existing.workspace_id = ws.id
);--> statement-breakpoint

INSERT INTO "workflow_status" (id, scope, workspace_id, project_id, type, name, category, position, created_at, updated_at)
SELECT
  'status_' || gen_random_uuid(),
  'project',
  NULL,
  p.id,
  t.type,
  c.name,
  CASE
    WHEN c.position = (SELECT MIN(position) FROM "column" WHERE project_id = c.project_id) THEN 'todo'
    WHEN c.is_final = true OR c.position = (SELECT MAX(position) FROM "column" WHERE project_id = c.project_id) THEN 'done'
    ELSE 'in_progress'
  END,
  COALESCE(c.position, 0),
  now(),
  now()
FROM "project" p
JOIN "column" c ON c.project_id = p.id
CROSS JOIN (
  VALUES
    ('epic'), ('story'), ('task'), ('bug'),
    ('change_request'), ('uat_bug'), ('other'), ('subtask')
) AS t(type)
WHERE p.apply_workflow_scheme = false
  AND NOT EXISTS (
    SELECT 1 FROM "workflow_status" existing
    WHERE existing.scope = 'project'
      AND existing.project_id = p.id
  );--> statement-breakpoint

INSERT INTO "workflow_status" (id, scope, workspace_id, project_id, type, name, category, position, created_at, updated_at)
SELECT 
  'status_' || gen_random_uuid(),
  'project',
  NULL,
  p.id,
  t.type,
  s.name,
  s.category,
  s.position,
  now(),
  now()
FROM "project" p
CROSS JOIN (
  VALUES 
    ('epic'), ('story'), ('task'), ('bug'), 
    ('change_request'), ('uat_bug'), ('other'), ('subtask')
) AS t(type)
CROSS JOIN (
  VALUES 
    ('To Do', 'todo', 0), 
    ('In Progress', 'in_progress', 1), 
    ('Done', 'done', 2)
) AS s(name, category, position)
WHERE p.apply_workflow_scheme = false
  AND NOT EXISTS (
    SELECT 1 FROM "column" WHERE project_id = p.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "workflow_status" existing
    WHERE existing.scope = 'project'
      AND existing.project_id = p.id
  );--> statement-breakpoint

UPDATE "task"
SET status_id = (
  SELECT ws.id
  FROM "workflow_status" ws
  JOIN "column" c ON c.name = ws.name
  WHERE ws.project_id = "task".project_id
    AND ws.type = "task".type
    AND c.id = "task".column_id
)
WHERE status_id IS NULL AND column_id IS NOT NULL AND EXISTS (
  SELECT 1 FROM "project" p WHERE p.id = "task".project_id AND p.apply_workflow_scheme = false
);--> statement-breakpoint

UPDATE "task"
SET status_id = (
  SELECT ws.id
  FROM "workflow_status" ws
  JOIN "project" p ON p.id = "task".project_id
  JOIN "column" c ON c.name = ws.name
  WHERE p.apply_workflow_scheme = true
    AND ws.scope = 'workspace'
    AND ws.workspace_id = p.workspace_id
    AND ws.type = "task".type
    AND c.id = "task".column_id
)
WHERE status_id IS NULL AND column_id IS NOT NULL;--> statement-breakpoint

UPDATE "task"
SET status_id = (
  SELECT ws.id
  FROM "workflow_status" ws
  WHERE ws.project_id = "task".project_id
    AND ws.type = "task".type
    AND LOWER(TRIM(ws.name)) = LOWER(TRIM("task".status))
  LIMIT 1
)
WHERE status_id IS NULL AND EXISTS (
  SELECT 1 FROM "project" p WHERE p.id = "task".project_id AND p.apply_workflow_scheme = false
);--> statement-breakpoint

UPDATE "task"
SET status_id = (
  SELECT ws.id
  FROM "workflow_status" ws
  JOIN "project" p ON p.id = "task".project_id
  WHERE p.apply_workflow_scheme = true
    AND ws.scope = 'workspace'
    AND ws.workspace_id = p.workspace_id
    AND ws.type = "task".type
    AND LOWER(TRIM(ws.name)) = LOWER(TRIM("task".status))
  LIMIT 1
)
WHERE status_id IS NULL;--> statement-breakpoint

UPDATE "task"
SET status_id = (
  SELECT ws.id
  FROM "workflow_status" ws
  WHERE ws.project_id = "task".project_id
    AND ws.type = "task".type
    AND ws.category = 'todo'
  ORDER BY ws.position ASC
  LIMIT 1
)
WHERE status_id IS NULL AND EXISTS (
  SELECT 1 FROM "project" p WHERE p.id = "task".project_id AND p.apply_workflow_scheme = false
);--> statement-breakpoint

UPDATE "task"
SET status_id = (
  SELECT ws.id
  FROM "workflow_status" ws
  JOIN "project" p ON p.id = "task".project_id
  WHERE p.apply_workflow_scheme = true
    AND ws.scope = 'workspace'
    AND ws.workspace_id = p.workspace_id
    AND ws.type = "task".type
    AND ws.category = 'todo'
  ORDER BY ws.position ASC
  LIMIT 1
)
WHERE status_id IS NULL;--> statement-breakpoint

UPDATE "workflow_rule"
SET status_id = (
  SELECT ws.id
  FROM "workflow_status" ws
  JOIN "column" c ON c.name = ws.name
  WHERE ws.project_id = "workflow_rule".project_id
    AND c.id = "workflow_rule".column_id
  LIMIT 1
)
WHERE status_id IS NULL AND column_id IS NOT NULL;
