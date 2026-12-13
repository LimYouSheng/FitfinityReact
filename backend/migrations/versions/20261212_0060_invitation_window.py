"""Bound the hourly staff invitation check by actor and creation time."""

from alembic import op

revision = "20261212_0060"
down_revision = "20261212_0059"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index(
        "ix_staff_invitations_actor_created", "staff_invitations", ["actor_id", "created_at"]
    )
    op.drop_index("ix_staff_invitations_actor_id", table_name="staff_invitations")


def downgrade():
    op.create_index("ix_staff_invitations_actor_id", "staff_invitations", ["actor_id"])
    op.drop_index("ix_staff_invitations_actor_created", table_name="staff_invitations")
