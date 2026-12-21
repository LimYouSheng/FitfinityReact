"""Keep legacy handoff receipts without requiring new inbox messages."""

from alembic import op

revision = "20261221_0072"
down_revision = "20261220_0071"
branch_labels = None
depends_on = None


def set_undo_scope(operations):
    op.execute(
        "ALTER TABLE package_action_receipts DROP CONSTRAINT ck_package_action_receipts_undo_scope"
    )
    op.execute(f"""
        ALTER TABLE package_action_receipts ADD CONSTRAINT ck_package_action_receipts_undo_scope
        CHECK (undo_expires_at IS NULL OR (operation IN ({operations})
            AND undo_expires_at > created_at))
    """)
    op.execute(f"""
        CREATE OR REPLACE FUNCTION ff_package_deletion_undo() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE action package_action_receipts%ROWTYPE;
        BEGIN
          SELECT * INTO STRICT action FROM package_action_receipts WHERE id=NEW.action_id;
          IF action.operation NOT IN ({operations}) OR action.undo_expires_at IS NULL
             OR action.undo_expires_at <= clock_timestamp()
             OR NOT EXISTS (SELECT 1 FROM session_archives WHERE action_id=action.id) THEN
            RAISE EXCEPTION 'Package action is not reversible' USING ERRCODE='23514';
          END IF;
          NEW.created_xid := pg_current_xact_id()::text;
          RETURN NEW;
        END $$;
    """)


def upgrade():
    set_undo_scope("'delete_sessions', 'deactivate'")
    op.alter_column("session_handoff_receipts", "message_id", nullable=True)


def downgrade():
    set_undo_scope("'delete_sessions'")
    # PostgreSQL refuses this change if a quiet receipt would be lost.
    op.alter_column("session_handoff_receipts", "message_id", nullable=False)
