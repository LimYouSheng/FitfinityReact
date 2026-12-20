"""Track first sign-in independently of invitation delivery and availability."""

import sqlalchemy as sa
from alembic import op

revision = "20261220_0070"
down_revision = "20261218_0069"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "staff_invitations",
        sa.Column("first_sign_in_pending", sa.Boolean, nullable=False, server_default=sa.false()),
    )
    # Old sessions can be pruned. An enrolled daily factor or recovery receipt
    # also identifies an established account even after sign-out or MFA reset.
    op.execute("""
        UPDATE staff_invitations AS i SET first_sign_in_pending = TRUE
        WHERE EXISTS (SELECT FROM trainers t WHERE t.user_id = i.user_id)
        AND NOT EXISTS (SELECT FROM auth_sessions s WHERE s.user_id = i.user_id)
        AND NOT EXISTS (SELECT FROM auth_daily_factors f
                        WHERE f.user_id = i.user_id AND f.credential_id IS NOT NULL)
        AND NOT EXISTS (SELECT FROM authenticator_resets r
                        JOIN staff_identities a ON a.id = r.identity_id
                        WHERE a.user_id = i.user_id)
    """)


def downgrade():
    op.drop_column("staff_invitations", "first_sign_in_pending")
