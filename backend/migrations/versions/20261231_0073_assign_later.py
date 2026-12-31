"""Allow explicit deferral of the assigned Trainer on unfinished sessions."""

from alembic import op

revision = "20261231_0073"
down_revision = "20261221_0072"
branch_labels = None
depends_on = None

COLUMNS = (
    ("training_sessions", "trainer_id"),
    ("training_sessions", "assigned_trainer_id"),
    ("mutation_training_sessions", "trainer_id"),
    ("session_archives", "trainer_id"),
    ("assignment_changes", "old_trainer_id"),
)


def capture_attribution(*, allow_restore):
    # Undo re-inserts an archived booking. Its immutable original attribution already
    # exists, even when its current assignment is empty. Never infer a new original.
    existing = (
        "IF NEW.trainer_id IS NULL AND EXISTS (SELECT 1 FROM session_trainer_attributions "
        "WHERE session_id=NEW.id) THEN RETURN NEW; END IF;"
        if allow_restore
        else ""
    )
    op.execute(f"""
        CREATE OR REPLACE FUNCTION ff_capture_session_attribution()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP='INSERT' THEN
            {existing}
            INSERT INTO session_trainer_attributions
                (session_id, original_trainer_id, performed_by_trainer_id, original_state)
            VALUES(NEW.id, NEW.trainer_id,
                CASE WHEN NEW.status='completed' THEN NEW.trainer_id END, 'captured')
            ON CONFLICT(session_id) DO NOTHING;
          ELSIF NEW.status='completed' AND OLD.status<>'completed' THEN
            UPDATE session_trainer_attributions SET performed_by_trainer_id=NEW.trainer_id
            WHERE session_id=NEW.id AND performed_by_trainer_id IS NULL;
          END IF;
          RETURN NEW;
        END $$;
    """)


def upgrade():
    for table, column in COLUMNS:
        op.alter_column(table, column, nullable=True)
    op.create_check_constraint(
        "completed_trainer", "training_sessions", "status <> 'completed' OR trainer_id IS NOT NULL"
    )
    op.create_check_constraint(
        "package_trainer", "assignment_changes", "purchase_id IS NULL OR old_trainer_id IS NOT NULL"
    )
    capture_attribution(allow_restore=True)


def downgrade():
    # Refuse downgrade when any retained evidence would require inventing a Trainer.
    for table, column in COLUMNS:
        op.alter_column(table, column, nullable=False)
    op.drop_constraint("completed_trainer", "training_sessions", type_="check")
    op.drop_constraint("package_trainer", "assignment_changes", type_="check")
    capture_attribution(allow_restore=False)
