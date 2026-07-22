CREATE TABLE "project_member" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"joined_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "project_member_project_id_user_id_unique" UNIQUE("project_id","user_id"),
	CONSTRAINT "project_member_role_check" CHECK ("project_member"."role" in ('pm', 'member'))
);
--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_member" ADD CONSTRAINT "project_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_member_project_id_idx" ON "project_member" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_member_user_id_idx" ON "project_member" USING btree ("user_id");--> statement-breakpoint

-- Preserve pre-RBAC access: every current workspace member starts as a member
-- of every existing project in that workspace.
INSERT INTO "project_member" ("id", "project_id", "user_id", "role", "joined_at")
SELECT
	'pm_' || md5(p."id" || ':' || wm."user_id"),
	p."id",
	wm."user_id",
	'member',
	COALESCE(p."created_at", now())
FROM "project" p
INNER JOIN "workspace_member" wm ON wm."workspace_id" = p."workspace_id"
ON CONFLICT ("project_id", "user_id") DO NOTHING;--> statement-breakpoint

-- Prefer the creator recorded by the audit trail when that user still belongs
-- to the workspace. DISTINCT ON picks the earliest creation event per project.
WITH project_creators AS (
	SELECT DISTINCT ON (a."project_id")
		a."project_id",
		a."user_id"
	FROM "audit_log" a
	INNER JOIN "project" p ON p."id" = a."project_id"
	INNER JOIN "workspace_member" wm
		ON wm."workspace_id" = p."workspace_id"
		AND wm."user_id" = a."user_id"
	WHERE a."action" = 'project.created'
		AND a."project_id" IS NOT NULL
		AND a."user_id" IS NOT NULL
	ORDER BY a."project_id", a."created_at" ASC
)
UPDATE "project_member" pm
SET "role" = 'pm'
FROM project_creators creator
WHERE pm."project_id" = creator."project_id"
	AND pm."user_id" = creator."user_id";--> statement-breakpoint

-- If the creator cannot be recovered, assign the workspace owner. The final
-- member fallback protects legacy/corrupt workspaces that have no owner role.
WITH fallback_owners AS (
	SELECT DISTINCT ON (p."id")
		p."id" AS "project_id",
		wm."user_id"
	FROM "project" p
	INNER JOIN "workspace_member" wm ON wm."workspace_id" = p."workspace_id"
	WHERE wm."role" = 'owner'
	ORDER BY p."id", wm."joined_at" ASC, wm."user_id" ASC
)
UPDATE "project_member" pm
SET "role" = 'pm'
FROM fallback_owners owner
WHERE pm."project_id" = owner."project_id"
	AND pm."user_id" = owner."user_id"
	AND NOT EXISTS (
		SELECT 1
		FROM "project_member" current_pm
		WHERE current_pm."project_id" = pm."project_id"
			AND current_pm."role" = 'pm'
	);--> statement-breakpoint

WITH fallback_members AS (
	SELECT DISTINCT ON (p."id")
		p."id" AS "project_id",
		wm."user_id"
	FROM "project" p
	INNER JOIN "workspace_member" wm ON wm."workspace_id" = p."workspace_id"
	ORDER BY
		p."id",
		CASE wm."role" WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
		wm."joined_at" ASC,
		wm."user_id" ASC
)
UPDATE "project_member" pm
SET "role" = 'pm'
FROM fallback_members fallback
WHERE pm."project_id" = fallback."project_id"
	AND pm."user_id" = fallback."user_id"
	AND NOT EXISTS (
		SELECT 1
		FROM "project_member" current_pm
		WHERE current_pm."project_id" = pm."project_id"
			AND current_pm."role" = 'pm'
	);--> statement-breakpoint

-- Serialize all direct membership removals/role changes on the parent project.
-- The API takes the same lock, while this trigger protects maintenance scripts
-- and other direct database writers from racing two PM removals.
CREATE OR REPLACE FUNCTION "lock_project_member_change"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF TG_OP = 'UPDATE' AND NEW."project_id" IS DISTINCT FROM OLD."project_id" THEN
		RAISE EXCEPTION 'A project membership cannot be moved between projects'
			USING
				ERRCODE = 'check_violation',
				CONSTRAINT = 'project_member_project_immutable';
	END IF;

	PERFORM 1
	FROM "project"
	WHERE "id" = OLD."project_id"
	FOR UPDATE;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;

	RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER "project_member_lock_before_change"
BEFORE DELETE OR UPDATE OF "project_id", "role" ON "project_member"
FOR EACH ROW
EXECUTE FUNCTION "lock_project_member_change"();--> statement-breakpoint

-- Guard direct writes as well as API writes from removing or demoting the last
-- PM. Project deletion is exempt because the parent project no longer exists.
CREATE OR REPLACE FUNCTION "enforce_project_has_pm"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	target_project_id text;
BEGIN
	target_project_id := OLD."project_id";

	IF EXISTS (SELECT 1 FROM "project" WHERE "id" = target_project_id)
		AND NOT EXISTS (
			SELECT 1
			FROM "project_member"
			WHERE "project_id" = target_project_id AND "role" = 'pm'
		)
	THEN
		RAISE EXCEPTION 'Project % must always have at least one PM', target_project_id
			USING
				ERRCODE = 'check_violation',
				CONSTRAINT = 'project_member_last_pm';
	END IF;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;

	RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER "project_member_require_pm_after_change"
AFTER DELETE OR UPDATE OF "project_id", "role" ON "project_member"
FOR EACH ROW
EXECUTE FUNCTION "enforce_project_has_pm"();--> statement-breakpoint

-- Better Auth owns workspace-member deletion. This trigger runs inside that
-- same transaction, assigns a replacement PM when required, and then removes
-- all memberships for the departing user.
CREATE OR REPLACE FUNCTION "cleanup_projects_for_workspace_member_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	affected_project record;
	removed_membership record;
	replacement record;
	replacement_membership_id text;
	replacement_old_role text;
BEGIN
	-- A workspace cascade is deleting the projects too, so no rescue is needed.
	IF NOT EXISTS (SELECT 1 FROM "workspace" WHERE "id" = OLD."workspace_id") THEN
		RETURN OLD;
	END IF;

	-- Legacy databases may contain duplicate workspace membership rows. Keep
	-- project access until the user's final row in this workspace is removed.
	IF EXISTS (
		SELECT 1
		FROM "workspace_member" duplicate_membership
		WHERE duplicate_membership."workspace_id" = OLD."workspace_id"
			AND duplicate_membership."user_id" = OLD."user_id"
			AND duplicate_membership."id" <> OLD."id"
	) THEN
		RETURN OLD;
	END IF;

	-- Offboarding can touch many memberships. Lock the workspace's projects in
	-- a stable order so concurrent departures cannot deadlock while promoting
	-- replacement PMs or deleting memberships.
	PERFORM p."id"
	FROM "project" p
	WHERE p."workspace_id" = OLD."workspace_id"
	ORDER BY p."id"
	FOR UPDATE;

	FOR affected_project IN
		SELECT p."id", p."name", p."workspace_id"
		FROM "project_member" pm
		INNER JOIN "project" p ON p."id" = pm."project_id"
		WHERE pm."user_id" = OLD."user_id"
			AND p."workspace_id" = OLD."workspace_id"
			AND pm."role" = 'pm'
			AND NOT EXISTS (
				SELECT 1
				FROM "project_member" another_pm
				WHERE another_pm."project_id" = pm."project_id"
					AND another_pm."role" = 'pm'
					AND another_pm."user_id" <> OLD."user_id"
			)
	LOOP
		SELECT wm."user_id", u."name", u."email"
		INTO replacement
		FROM "workspace_member" wm
		INNER JOIN "user" u ON u."id" = wm."user_id"
		WHERE wm."workspace_id" = OLD."workspace_id"
			AND wm."user_id" <> OLD."user_id"
			AND wm."role" = 'owner'
		ORDER BY wm."joined_at" ASC, wm."user_id" ASC
		LIMIT 1;

		IF replacement."user_id" IS NULL THEN
			RAISE EXCEPTION 'Assign another workspace member before removing the last PM from project %', affected_project."id"
				USING
					ERRCODE = 'check_violation',
					CONSTRAINT = 'workspace_member_pm_replacement_required';
		END IF;

		SELECT pm."role"
		INTO replacement_old_role
		FROM "project_member" pm
		WHERE pm."project_id" = affected_project."id"
			AND pm."user_id" = replacement."user_id";

		INSERT INTO "project_member" ("id", "project_id", "user_id", "role", "joined_at")
		VALUES (
			'pm_' || md5(affected_project."id" || ':' || replacement."user_id"),
			affected_project."id",
			replacement."user_id",
			'pm',
			now()
		)
		ON CONFLICT ("project_id", "user_id")
		DO UPDATE SET "role" = 'pm'
		RETURNING "id" INTO replacement_membership_id;

		INSERT INTO "audit_log" (
			"id", "workspace_id", "workspace_name", "project_id", "project_name",
			"user_name", "action", "entity_type", "entity_id", "entity_name",
			"changes", "snapshot", "created_at"
		)
		SELECT
			'audit_' || md5(clock_timestamp()::text || random()::text || replacement_membership_id),
			affected_project."workspace_id",
			w."name",
			affected_project."id",
			affected_project."name",
			'System',
			'project.member_role_changed',
			'project',
			replacement_membership_id,
			replacement."name",
			jsonb_build_array(jsonb_build_object(
				'field', 'role',
				'oldValue', replacement_old_role,
				'newValue', 'pm'
			)),
			jsonb_build_object(
				'projectId', affected_project."id",
				'userId', replacement."user_id",
				'role', 'pm'
			),
			now()
		FROM "workspace" w
		WHERE w."id" = affected_project."workspace_id";
	END LOOP;

	FOR removed_membership IN
		SELECT pm."id", pm."project_id", pm."role", p."name" AS "project_name", u."name"
		FROM "project_member" pm
		INNER JOIN "project" p ON p."id" = pm."project_id"
		INNER JOIN "user" u ON u."id" = pm."user_id"
		WHERE pm."user_id" = OLD."user_id"
			AND p."workspace_id" = OLD."workspace_id"
	LOOP
		INSERT INTO "audit_log" (
			"id", "workspace_id", "workspace_name", "project_id", "project_name",
			"user_name", "action", "entity_type", "entity_id", "entity_name",
			"changes", "snapshot", "created_at"
		)
		SELECT
			'audit_' || md5(clock_timestamp()::text || random()::text || removed_membership."id"),
			OLD."workspace_id",
			w."name",
			removed_membership."project_id",
			removed_membership."project_name",
			'System',
			'project.member_removed',
			'project',
			removed_membership."id",
			removed_membership."name",
			jsonb_build_array(jsonb_build_object(
				'field', 'role',
				'oldValue', removed_membership."role",
				'newValue', NULL
			)),
			jsonb_build_object(
				'projectId', removed_membership."project_id",
				'userId', OLD."user_id",
				'role', removed_membership."role"
			),
			now()
		FROM "workspace" w
		WHERE w."id" = OLD."workspace_id";
	END LOOP;

	DELETE FROM "project_member" pm
	USING "project" p
	WHERE pm."project_id" = p."id"
		AND pm."user_id" = OLD."user_id"
		AND p."workspace_id" = OLD."workspace_id";

	-- Preserve completed work as history, but an offboarded user must not stay
	-- assigned to active tasks in any project of the workspace (including
	-- projects they accessed only through an Owner/Admin override).
	UPDATE "task" t
	SET "assignee_id" = NULL
	FROM "project" p
	WHERE t."project_id" = p."id"
		AND p."workspace_id" = OLD."workspace_id"
		AND t."assignee_id" = OLD."user_id"
		AND t."is_deleted" = false
		AND t."status" <> 'archived'
		AND NOT EXISTS (
			SELECT 1
			FROM "column" c
			WHERE c."project_id" = t."project_id"
				AND c."is_final" = true
				AND (c."id" = t."column_id" OR c."slug" = t."status")
		);

	DELETE FROM "task_follower" tf
	USING "task" t, "project" p
	WHERE tf."task_id" = t."id"
		AND t."project_id" = p."id"
		AND p."workspace_id" = OLD."workspace_id"
		AND tf."user_id" = OLD."user_id";

	RETURN OLD;
END;
$$;--> statement-breakpoint

CREATE TRIGGER "workspace_member_cleanup_project_memberships"
BEFORE DELETE ON "workspace_member"
FOR EACH ROW
EXECUTE FUNCTION "cleanup_projects_for_workspace_member_delete"();
--> statement-breakpoint

-- A workspace Owner/Admin may be assigned work in projects without a direct
-- membership. If that override is removed, clean only the project references
-- for which the user no longer has direct access.
CREATE OR REPLACE FUNCTION "cleanup_projects_for_workspace_role_demotion"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF OLD."role" IN ('owner', 'admin')
		AND NEW."role" NOT IN ('owner', 'admin')
	THEN
		UPDATE "task" t
		SET "assignee_id" = NULL
		FROM "project" p
		WHERE t."project_id" = p."id"
			AND p."workspace_id" = NEW."workspace_id"
			AND t."assignee_id" = NEW."user_id"
			AND t."is_deleted" = false
			AND t."status" <> 'archived'
			AND NOT EXISTS (
				SELECT 1
				FROM "project_member" pm
				WHERE pm."project_id" = t."project_id"
					AND pm."user_id" = NEW."user_id"
			)
			AND NOT EXISTS (
				SELECT 1
				FROM "column" c
				WHERE c."project_id" = t."project_id"
					AND c."is_final" = true
					AND (c."id" = t."column_id" OR c."slug" = t."status")
			);

		DELETE FROM "task_follower" tf
		USING "task" t, "project" p
		WHERE tf."task_id" = t."id"
			AND t."project_id" = p."id"
			AND p."workspace_id" = NEW."workspace_id"
			AND tf."user_id" = NEW."user_id"
			AND NOT EXISTS (
				SELECT 1
				FROM "project_member" pm
				WHERE pm."project_id" = t."project_id"
					AND pm."user_id" = NEW."user_id"
			);
	END IF;

	RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER "workspace_member_cleanup_override_demotion"
AFTER UPDATE OF "role" ON "workspace_member"
FOR EACH ROW
EXECUTE FUNCTION "cleanup_projects_for_workspace_role_demotion"();
--> statement-breakpoint

-- Keep the cross-table invariant at the database boundary too: a project
-- member must belong to the same workspace as the project. The API performs
-- the same validation to return a friendly 400 response.
CREATE OR REPLACE FUNCTION "validate_project_member_workspace"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	project_workspace_id text;
BEGIN
	SELECT p."workspace_id"
	INTO project_workspace_id
	FROM "project" p
	WHERE p."id" = NEW."project_id";

	IF project_workspace_id IS NULL THEN
		RAISE EXCEPTION 'Project % does not exist', NEW."project_id"
			USING
				ERRCODE = 'foreign_key_violation',
				CONSTRAINT = 'project_member_project_exists';
	END IF;

	IF NOT EXISTS (
		SELECT 1
		FROM "workspace_member" wm
		WHERE wm."workspace_id" = project_workspace_id
			AND wm."user_id" = NEW."user_id"
	) THEN
		RAISE EXCEPTION 'User % is not a member of project workspace %', NEW."user_id", project_workspace_id
			USING
				ERRCODE = 'foreign_key_violation',
				CONSTRAINT = 'project_member_workspace_match';
	END IF;

	RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE TRIGGER "project_member_validate_workspace"
BEFORE INSERT OR UPDATE OF "project_id", "user_id" ON "project_member"
FOR EACH ROW
EXECUTE FUNCTION "validate_project_member_workspace"();--> statement-breakpoint

-- Project creation and its first PM are written in one transaction. A deferred
-- constraint allows that transaction shape while rejecting a directly-created
-- project that would commit without any PM.
CREATE OR REPLACE FUNCTION "enforce_new_project_has_pm"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM "project" WHERE "id" = NEW."id")
		AND NOT EXISTS (
			SELECT 1
			FROM "project_member"
			WHERE "project_id" = NEW."id" AND "role" = 'pm'
		)
	THEN
		RAISE EXCEPTION 'Project % must have at least one PM before commit', NEW."id"
			USING
				ERRCODE = 'check_violation',
				CONSTRAINT = 'project_has_pm';
	END IF;

	RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE CONSTRAINT TRIGGER "project_require_pm_after_insert"
AFTER INSERT ON "project"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "enforce_new_project_has_pm"();
