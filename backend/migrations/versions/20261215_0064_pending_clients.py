"""Allow new clients to complete intake before buying their first package."""

from alembic import op

revision = "20261215_0064"
down_revision = "20261214_0063"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        "ALTER TABLE trainers ADD COLUMN awaiting_availability BOOLEAN NOT NULL DEFAULT false"
    )
    op.execute("ALTER TABLE clients ADD COLUMN requires_intake BOOLEAN NOT NULL DEFAULT false")
    op.execute("ALTER TABLE clients ALTER COLUMN trainer_id DROP NOT NULL")
    op.execute("ALTER TABLE mutation_clients ALTER COLUMN trainer_id DROP NOT NULL")
    op.create_check_constraint(
        "assigned_or_intake", "clients", "trainer_id IS NOT NULL OR requires_intake"
    )


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM clients WHERE requires_intake)
        OR EXISTS (SELECT 1 FROM mutation_clients WHERE trainer_id IS NULL)
        OR EXISTS (SELECT 1 FROM trainers WHERE awaiting_availability) THEN
            RAISE EXCEPTION 'pending client downgrade refused';
        END IF;
    END $$""")
    op.drop_constraint("assigned_or_intake", "clients", type_="check")
    op.execute("ALTER TABLE clients ALTER COLUMN trainer_id SET NOT NULL")
    op.execute("ALTER TABLE mutation_clients ALTER COLUMN trainer_id SET NOT NULL")
    op.drop_column("clients", "requires_intake")
    op.drop_column("trainers", "awaiting_availability")
