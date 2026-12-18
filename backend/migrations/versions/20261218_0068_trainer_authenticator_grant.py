"""Delegate Trainer authenticator recovery independently of Trainer management."""

import sqlalchemy as sa
from alembic import op

revision = "20261218_0068"
down_revision = "20261218_0067"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "staff_users",
        sa.Column(
            "reset_trainer_authenticators", sa.Boolean, nullable=False, server_default=sa.false()
        ),
    )
    op.create_check_constraint(
        "admin_trainer_reset", "staff_users", "role = 'admin' OR NOT reset_trainer_authenticators"
    )


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM staff_users WHERE reset_trainer_authenticators) THEN
            RAISE EXCEPTION 'revoke delegated Trainer reset permission before downgrade';
        END IF;
    END $$""")
    op.drop_constraint("admin_trainer_reset", "staff_users", type_="check")
    op.drop_column("staff_users", "reset_trainer_authenticators")
