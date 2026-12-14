"""Separate package management from client permissions for existing trainers."""

from alembic import op

revision = "20261214_0063"
down_revision = "20261213_0062"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE trainers ADD COLUMN can_manage_packages BOOLEAN NOT NULL DEFAULT false")


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM trainers WHERE can_manage_packages) THEN
            RAISE EXCEPTION 'enabled package permission downgrade refused';
        END IF;
    END $$""")
    op.drop_column("trainers", "can_manage_packages")
