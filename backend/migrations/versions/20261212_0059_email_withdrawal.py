"""Withdraw stable email requests while preserving identity and immutable receipts."""

from alembic import op

revision = "20261212_0059"
down_revision = "20261201_0058"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
ALTER TABLE staff_email_changes
  ADD COLUMN cancelled_by UUID REFERENCES staff_users(id),
  ADD CONSTRAINT ck_staff_email_changes_cancelled_terminal CHECK (
    cancelled_by IS NULL OR (state = 'superseded' AND reservation_released_at IS NOT NULL)
  );
CREATE INDEX ix_staff_email_changes_cancelled_user ON staff_email_changes
  (user_id, superseded_at DESC) WHERE cancelled_by IS NOT NULL;
CREATE OR REPLACE FUNCTION ff_staff_email_evidence() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable email change evidence' USING ERRCODE = '23514';
  END IF;
  IF OLD.state = 'completed' OR
     (OLD.id, OLD.user_id, OLD.identity_id, OLD.old_email, OLD.new_email,
      OLD.actor_id, OLD.actor_name, OLD.request_key, OLD.created_at,
      OLD.trainer_version, OLD.supersedes_id)
     IS DISTINCT FROM
     (NEW.id, NEW.user_id, NEW.identity_id, NEW.old_email, NEW.new_email,
      NEW.actor_id, NEW.actor_name, NEW.request_key, NEW.created_at,
      NEW.trainer_version, NEW.supersedes_id) THEN
    RAISE EXCEPTION 'immutable email change evidence' USING ERRCODE = '23514';
  END IF;
  -- Cancellation is an audited terminal supersession, also understood by older readers.
  -- Only lease cleanup and the terminal evidence may change in this transition.
  IF NEW.cancelled_by IS DISTINCT FROM OLD.cancelled_by THEN
    IF OLD.cancelled_by IS NOT NULL OR OLD.state NOT IN ('requested','pending','sending')
       OR NEW.state <> 'superseded' OR NEW.superseded_at IS NULL
       OR NEW.reservation_released_at IS DISTINCT FROM NEW.superseded_at
       OR NEW.lease_id IS NOT NULL OR NEW.lease_until IS NOT NULL
       OR to_jsonb(OLD) - 'state' - 'lease_id' - 'lease_until' - 'cancelled_by'
          - 'superseded_at' - 'reservation_released_at' IS DISTINCT FROM
          to_jsonb(NEW) - 'state' - 'lease_id' - 'lease_until' - 'cancelled_by'
          - 'superseded_at' - 'reservation_released_at' THEN
      RAISE EXCEPTION 'invalid email cancellation' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.state = 'completed' AND OLD.state <> 'completed' THEN
    NEW.reservation_released_at := NEW.completed_at;
  END IF;
  IF OLD.state = 'superseded' THEN
    IF to_jsonb(OLD) - 'reservation_released_at' IS DISTINCT FROM
       to_jsonb(NEW) - 'reservation_released_at'
       OR OLD.reservation_released_at IS NOT NULL
       OR NEW.reservation_released_at IS NULL
       OR NOT EXISTS (
         WITH RECURSIVE successors AS (
           SELECT id, state, user_id, identity_id, cancelled_by FROM staff_email_changes
             WHERE supersedes_id = OLD.id
           UNION ALL
           SELECT c.id, c.state, c.user_id, c.identity_id, c.cancelled_by FROM staff_email_changes c
             JOIN successors s ON c.supersedes_id = s.id
         ) SELECT 1 FROM successors WHERE (state = 'completed' OR cancelled_by IS NOT NULL)
             AND user_id = OLD.user_id AND identity_id = OLD.identity_id
       ) THEN
      RAISE EXCEPTION 'immutable superseded email evidence' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.state = 'superseded' THEN
    IF OLD.state NOT IN ('requested', 'pending') OR OLD.lease_id IS NOT NULL
       OR NEW.lease_id IS NOT NULL OR NEW.superseded_at IS NULL
       OR NEW.reservation_released_at IS NOT NULL
       OR to_jsonb(OLD) - 'state' - 'superseded_at' IS DISTINCT FROM
          to_jsonb(NEW) - 'state' - 'superseded_at' THEN
      RAISE EXCEPTION 'email provider action must reconcile before correction'
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.reservation_released_at IS DISTINCT FROM OLD.reservation_released_at
        AND (NEW.state <> 'completed' OR NEW.reservation_released_at IS NULL) THEN
    RAISE EXCEPTION 'email reservation needs verified completion' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE OR REPLACE FUNCTION ff_release_email_predecessors() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  WITH RECURSIVE ancestors AS (
    SELECT id, supersedes_id FROM staff_email_changes WHERE id = NEW.supersedes_id
    UNION ALL
    SELECT prior.id, prior.supersedes_id FROM staff_email_changes prior
      JOIN ancestors child ON prior.id = child.supersedes_id
  ) UPDATE staff_email_changes SET reservation_released_at = NEW.reservation_released_at
    WHERE id IN (SELECT id FROM ancestors) AND state = 'superseded'
      AND user_id = NEW.user_id AND identity_id = NEW.identity_id
      AND reservation_released_at IS NULL;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER ff_email_release ON staff_email_changes;
CREATE TRIGGER ff_email_release AFTER UPDATE OF state ON staff_email_changes
  FOR EACH ROW WHEN ((NEW.state = 'completed' AND OLD.state <> 'completed')
                     OR NEW.cancelled_by IS NOT NULL)
  EXECUTE FUNCTION ff_release_email_predecessors();
""")


def downgrade():
    op.execute("""
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM staff_email_changes WHERE cancelled_by IS NOT NULL) THEN
    RAISE EXCEPTION 'email cancellation evidence downgrade refused';
  END IF;
END $$;
CREATE OR REPLACE FUNCTION ff_staff_email_evidence() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'immutable email change evidence' USING ERRCODE = '23514';
  END IF;
  IF OLD.state = 'completed' OR
     (OLD.id, OLD.user_id, OLD.identity_id, OLD.old_email, OLD.new_email,
      OLD.actor_id, OLD.actor_name, OLD.request_key, OLD.created_at,
      OLD.trainer_version, OLD.supersedes_id)
     IS DISTINCT FROM
     (NEW.id, NEW.user_id, NEW.identity_id, NEW.old_email, NEW.new_email,
      NEW.actor_id, NEW.actor_name, NEW.request_key, NEW.created_at,
      NEW.trainer_version, NEW.supersedes_id) THEN
    RAISE EXCEPTION 'immutable email change evidence' USING ERRCODE = '23514';
  END IF;
  IF NEW.state = 'completed' AND OLD.state <> 'completed' THEN
    NEW.reservation_released_at := NEW.completed_at;
  END IF;
  IF OLD.state = 'superseded' THEN
    IF to_jsonb(OLD) - 'reservation_released_at' IS DISTINCT FROM
       to_jsonb(NEW) - 'reservation_released_at'
       OR OLD.reservation_released_at IS NOT NULL
       OR NEW.reservation_released_at IS NULL
       OR NOT EXISTS (
         WITH RECURSIVE successors AS (
           SELECT id, state, user_id, identity_id FROM staff_email_changes
             WHERE supersedes_id = OLD.id
           UNION ALL
           SELECT c.id, c.state, c.user_id, c.identity_id FROM staff_email_changes c
             JOIN successors s ON c.supersedes_id = s.id
         ) SELECT 1 FROM successors WHERE state = 'completed'
             AND user_id = OLD.user_id AND identity_id = OLD.identity_id
       ) THEN
      RAISE EXCEPTION 'immutable superseded email evidence' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.state = 'superseded' THEN
    IF OLD.state NOT IN ('requested', 'pending') OR OLD.lease_id IS NOT NULL
       OR NEW.lease_id IS NOT NULL OR NEW.superseded_at IS NULL
       OR NEW.reservation_released_at IS NOT NULL
       OR to_jsonb(OLD) - 'state' - 'superseded_at' IS DISTINCT FROM
          to_jsonb(NEW) - 'state' - 'superseded_at' THEN
      RAISE EXCEPTION 'email provider action must reconcile before correction'
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.reservation_released_at IS DISTINCT FROM OLD.reservation_released_at
        AND (NEW.state <> 'completed' OR NEW.reservation_released_at IS NULL) THEN
    RAISE EXCEPTION 'email reservation needs verified completion' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE OR REPLACE FUNCTION ff_release_email_predecessors() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  WITH RECURSIVE ancestors AS (
    SELECT id, supersedes_id FROM staff_email_changes WHERE id = NEW.supersedes_id
    UNION ALL
    SELECT prior.id, prior.supersedes_id FROM staff_email_changes prior
      JOIN ancestors child ON prior.id = child.supersedes_id
  ) UPDATE staff_email_changes SET reservation_released_at = NEW.completed_at
    WHERE id IN (SELECT id FROM ancestors) AND state = 'superseded'
      AND user_id = NEW.user_id AND identity_id = NEW.identity_id
      AND reservation_released_at IS NULL;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER ff_email_release ON staff_email_changes;
CREATE TRIGGER ff_email_release AFTER UPDATE OF state ON staff_email_changes
  FOR EACH ROW WHEN (NEW.state = 'completed' AND OLD.state <> 'completed')
  EXECUTE FUNCTION ff_release_email_predecessors();
ALTER TABLE staff_email_changes DROP COLUMN cancelled_by;
""")
