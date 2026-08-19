-- Roll back:
--   0047_fearless_orphan.sql
--   0046_cold_shinobi_shaw.sql
--
-- Run only while the Kaneo API and background workers are stopped.
-- Take a database backup before running this script.
-- After rollback, run a code revision whose Drizzle journal ends at 0045.
-- Starting the current revision will apply 0046 and 0047 again.
--
-- Data preservation:
-- - Tasks with status_id are mapped back to the single legacy project column
--   whose normalized name matches workflow_status.name. task.status is restored
--   to that column's slug.
-- - Workflow rules whose column_id is null are mapped back the same way.
-- - The transaction aborts if any required mapping is missing or ambiguous.
--
-- Limit:
-- 0047 deleted duplicate workflow_status rows. A rollback cannot reconstruct
-- those deleted duplicates without a pre-migration backup.

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '5min';

-- Refuse partial/incorrect rollback targets before taking exclusive locks.
DO $rollback_preconditions$
BEGIN
  IF to_regclass('public.workflow_status') IS NULL THEN
    RAISE EXCEPTION
      'Cannot roll back 0046/0047: public.workflow_status does not exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project'
      AND column_name = 'apply_workflow_scheme'
  ) THEN
    RAISE EXCEPTION
      'Cannot roll back 0046: project.apply_workflow_scheme does not exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'task'
      AND column_name = 'status_id'
  ) THEN
    RAISE EXCEPTION
      'Cannot roll back 0047: task.status_id does not exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'workflow_rule'
      AND column_name = 'status_id'
  ) THEN
    RAISE EXCEPTION
      'Cannot roll back 0047: workflow_rule.status_id does not exist';
  END IF;
END;
$rollback_preconditions$;

LOCK TABLE
  "project",
  "task",
  "workflow_rule",
  "workflow_status",
  "column"
IN ACCESS EXCLUSIVE MODE;

-- A status can be rolled back only when it has exactly one matching legacy
-- column in the task/rule project. Zero matches would lose the current status;
-- multiple matches would make the rollback non-deterministic.
DO $rollback_mapping_checks$
DECLARE
  invalid_task_count bigint;
  invalid_rule_count bigint;
BEGIN
  SELECT COUNT(*)
  INTO invalid_task_count
  FROM "task" t
  JOIN "workflow_status" ws ON ws.id = t.status_id
  WHERE t.status_id IS NOT NULL
    AND (
      SELECT COUNT(*)
      FROM "column" c
      WHERE c.project_id = t.project_id
        AND LOWER(
          REGEXP_REPLACE(TRIM(c.name), '[-_\s]+', '', 'g')
        ) = LOWER(
          REGEXP_REPLACE(TRIM(ws.name), '[-_\s]+', '', 'g')
        )
    ) <> 1;

  IF invalid_task_count > 0 THEN
    RAISE EXCEPTION
      'Rollback aborted: % task(s) have no unique legacy column matching workflow_status.name',
      invalid_task_count
      USING HINT =
        'Create or rename the corresponding project columns, then rerun the rollback.';
  END IF;

  SELECT COUNT(*)
  INTO invalid_rule_count
  FROM "workflow_rule" wr
  LEFT JOIN "workflow_status" ws ON ws.id = wr.status_id
  WHERE wr.column_id IS NULL
    AND (
      wr.status_id IS NULL
      OR (
        SELECT COUNT(*)
        FROM "column" c
        WHERE c.project_id = wr.project_id
          AND LOWER(
            REGEXP_REPLACE(TRIM(c.name), '[-_\s]+', '', 'g')
          ) = LOWER(
            REGEXP_REPLACE(TRIM(ws.name), '[-_\s]+', '', 'g')
          )
      ) <> 1
    );

  IF invalid_rule_count > 0 THEN
    RAISE EXCEPTION
      'Rollback aborted: % workflow rule(s) cannot be restored to a unique legacy column',
      invalid_rule_count
      USING HINT =
        'Assign column_id or create the matching project column, then rerun the rollback.';
  END IF;
END;
$rollback_mapping_checks$;

-- Restore legacy task state before removing task.status_id.
WITH task_column_mapping AS (
  SELECT
    t.id AS task_id,
    c.id AS column_id,
    c.slug AS status_slug
  FROM "task" t
  JOIN "workflow_status" ws ON ws.id = t.status_id
  JOIN "column" c
    ON c.project_id = t.project_id
   AND LOWER(
     REGEXP_REPLACE(TRIM(c.name), '[-_\s]+', '', 'g')
   ) = LOWER(
     REGEXP_REPLACE(TRIM(ws.name), '[-_\s]+', '', 'g')
   )
  WHERE t.status_id IS NOT NULL
)
UPDATE "task" t
SET
  column_id = mapping.column_id,
  status = mapping.status_slug
FROM task_column_mapping mapping
WHERE t.id = mapping.task_id;

-- Restore the mandatory legacy workflow_rule.column_id.
WITH rule_column_mapping AS (
  SELECT
    wr.id AS rule_id,
    c.id AS column_id
  FROM "workflow_rule" wr
  JOIN "workflow_status" ws ON ws.id = wr.status_id
  JOIN "column" c
    ON c.project_id = wr.project_id
   AND LOWER(
     REGEXP_REPLACE(TRIM(c.name), '[-_\s]+', '', 'g')
   ) = LOWER(
     REGEXP_REPLACE(TRIM(ws.name), '[-_\s]+', '', 'g')
   )
  WHERE wr.column_id IS NULL
)
UPDATE "workflow_rule" wr
SET column_id = mapping.column_id
FROM rule_column_mapping mapping
WHERE wr.id = mapping.rule_id;

-- Roll back 0047 schema changes.
ALTER TABLE "task"
  DROP CONSTRAINT IF EXISTS "task_status_id_workflow_status_id_fk";

ALTER TABLE "workflow_rule"
  DROP CONSTRAINT IF EXISTS "workflow_rule_status_id_workflow_status_id_fk";

ALTER TABLE "workflow_rule"
  ALTER COLUMN "column_id" SET NOT NULL;

ALTER TABLE "task"
  DROP COLUMN "status_id";

ALTER TABLE "workflow_rule"
  DROP COLUMN "status_id";

-- Roll back 0046. Constraints and indexes owned by workflow_status are removed
-- together with the table.
DROP TABLE "workflow_status";

ALTER TABLE "project"
  DROP COLUMN "apply_workflow_scheme";

-- Keep Drizzle's migration ledger consistent when these migrations were
-- previously recorded. This is a no-op for databases where the schema was
-- applied manually but the ledger rows are already absent.
DELETE FROM "drizzle"."__drizzle_migrations"
WHERE created_at IN (
  1784703732923, -- 0046_cold_shinobi_shaw
  1785120294073  -- 0047_fearless_orphan
);

COMMIT;
