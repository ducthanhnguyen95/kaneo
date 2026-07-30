-- Complete partially seeded workflow schemes. 0048 originally skipped an
-- entire owner as soon as any status existed, which could leave issue types or
-- individual statuses missing.
INSERT INTO "workflow_status" (
  id, scope, workspace_id, project_id, type, name, category, position,
  created_at, updated_at
)
SELECT
  'status_' || md5(ws.id || ':' || issue_type.type || ':' || status.name),
  'workspace',
  ws.id,
  NULL,
  issue_type.type,
  status.name,
  status.category,
  status.position,
  now(),
  now()
FROM "workspace" ws
CROSS JOIN (
  VALUES
    ('epic'), ('story'), ('task'), ('bug'),
    ('change_request'), ('uat_bug'), ('other'), ('subtask')
) AS issue_type(type)
CROSS JOIN (
  VALUES
    ('To Do', 'todo', 0),
    ('In Progress', 'in_progress', 1),
    ('Done', 'done', 2)
) AS status(name, category, position)
WHERE NOT EXISTS (
  SELECT 1
  FROM "workflow_status" existing
  WHERE existing.scope = 'workspace'
    AND existing.workspace_id = ws.id
    AND existing.type = issue_type.type
    AND existing.name = status.name
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO "workflow_status" (
  id, scope, workspace_id, project_id, type, name, category, position,
  created_at, updated_at
)
SELECT
  'status_' || md5(p.id || ':' || issue_type.type || ':' || c.name),
  'project',
  NULL,
  p.id,
  issue_type.type,
  c.name,
  CASE
    WHEN c.position = (
      SELECT MIN(first_column.position)
      FROM "column" first_column
      WHERE first_column.project_id = c.project_id
    ) THEN 'todo'
    WHEN c.is_final = true OR c.position = (
      SELECT MAX(last_column.position)
      FROM "column" last_column
      WHERE last_column.project_id = c.project_id
    ) THEN 'done'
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
) AS issue_type(type)
WHERE p.apply_workflow_scheme = false
  AND NOT EXISTS (
    SELECT 1
    FROM "workflow_status" existing
    WHERE existing.scope = 'project'
      AND existing.project_id = p.id
      AND existing.type = issue_type.type
      AND existing.name = c.name
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO "workflow_status" (
  id, scope, workspace_id, project_id, type, name, category, position,
  created_at, updated_at
)
SELECT
  'status_' || md5(p.id || ':' || issue_type.type || ':' || status.name),
  'project',
  NULL,
  p.id,
  issue_type.type,
  status.name,
  status.category,
  status.position,
  now(),
  now()
FROM "project" p
CROSS JOIN (
  VALUES
    ('epic'), ('story'), ('task'), ('bug'),
    ('change_request'), ('uat_bug'), ('other'), ('subtask')
) AS issue_type(type)
CROSS JOIN (
  VALUES
    ('To Do', 'todo', 0),
    ('In Progress', 'in_progress', 1),
    ('Done', 'done', 2)
) AS status(name, category, position)
WHERE p.apply_workflow_scheme = false
  AND NOT EXISTS (
    SELECT 1 FROM "column" c WHERE c.project_id = p.id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "workflow_status" existing
    WHERE existing.scope = 'project'
      AND existing.project_id = p.id
      AND existing.type = issue_type.type
      AND existing.name = status.name
  )
ON CONFLICT (id) DO NOTHING;

-- Re-evaluate the original legacy value before overwriting task.status. This
-- repairs tasks that 0048 may have assigned to the first To Do status because
-- "in-progress" did not compare equal to "In Progress".
WITH matched_status AS (
  SELECT DISTINCT ON (t.id)
    t.id AS task_id,
    ws.id AS status_id,
    ws.name AS status_name
  FROM "task" t
  JOIN "project" p ON p.id = t.project_id
  JOIN "workflow_status" ws
    ON ws.type = t.type
   AND (
     (
       p.apply_workflow_scheme = false
       AND ws.scope = 'project'
       AND ws.project_id = p.id
     ) OR (
       p.apply_workflow_scheme = true
       AND ws.scope = 'workspace'
       AND ws.workspace_id = p.workspace_id
     )
   )
  LEFT JOIN "column" c ON c.id = t.column_id
  WHERE
    regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g')
      = regexp_replace(lower(trim(t.status)), '[-_[:space:]]+', '', 'g')
    OR (
      c.id IS NOT NULL
      AND regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g')
        = regexp_replace(lower(trim(c.name)), '[-_[:space:]]+', '', 'g')
    )
    OR (
      c.id IS NOT NULL
      AND regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g')
        = regexp_replace(lower(trim(c.slug)), '[-_[:space:]]+', '', 'g')
    )
  ORDER BY
    t.id,
    CASE
      WHEN regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g')
        = regexp_replace(lower(trim(t.status)), '[-_[:space:]]+', '', 'g')
      THEN 0
      ELSE 1
    END,
    ws.position,
    ws.id
)
UPDATE "task" t
SET
  status_id = matched.status_id,
  status = matched.status_name
FROM matched_status matched
WHERE t.id = matched.task_id
  AND (
    t.status_id IS DISTINCT FROM matched.status_id
    OR t.status IS DISTINCT FROM matched.status_name
  );

-- If 0048 silently pointed an unmatchable legacy value at To Do, remove that
-- pointer and preserve the legacy text instead of changing Kaneo without a Jira
-- transition. Such rows remain visible and can be repaired explicitly.
UPDATE "task" t
SET status_id = NULL
FROM "workflow_status" ws
WHERE t.status_id = ws.id
  AND t.status NOT IN ('planned', 'archived')
  AND regexp_replace(lower(trim(t.status)), '[-_[:space:]]+', '', 'g')
    <> regexp_replace(lower(trim(ws.name)), '[-_[:space:]]+', '', 'g');

-- Retain old mapping keys and add workflow-status-name aliases. This is
-- especially important for custom slugs whose text cannot be derived from the
-- new name (for example "qa-ready" -> "Ready for Quality Assurance").
WITH jira_mapping_aliases AS (
  SELECT
    integration.id,
    jsonb_object_agg(c.name, integration.config::jsonb->'statusMapping'->c.slug)
      AS aliases
  FROM "integration" integration
  JOIN "column" c ON c.project_id = integration.project_id
  WHERE integration.type = 'jira'
    AND jsonb_typeof(integration.config::jsonb->'statusMapping') = 'object'
    AND integration.config::jsonb->'statusMapping' ? c.slug
  GROUP BY integration.id
)
UPDATE "integration" integration
SET config = jsonb_set(
  integration.config::jsonb,
  '{statusMapping}',
  aliases.aliases || (integration.config::jsonb->'statusMapping'),
  true
)::text
FROM jira_mapping_aliases aliases
WHERE integration.id = aliases.id;
