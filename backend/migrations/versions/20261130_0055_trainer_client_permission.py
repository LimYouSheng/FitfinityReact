"""Add an owner-controlled client-creation permission, disabled for existing trainers."""

from alembic import op

revision = "20261130_0055"
down_revision = "20261128_0054"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE trainers ADD COLUMN can_add_client BOOLEAN NOT NULL DEFAULT false")


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM trainers WHERE can_add_client) THEN
            RAISE EXCEPTION 'enabled trainer permission downgrade refused';
        END IF;
    END $$""")
    op.drop_column("trainers", "can_add_client")
