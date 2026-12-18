"""Reserve one setup per account and journal Owner-initiated authenticator resets."""

import sqlalchemy as sa
from alembic import op

revision = "20261218_0067"
down_revision = "20261217_0066"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "auth_daily_factors",
        sa.Column("shared", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("auth_daily_factors", sa.Column("setup_step", sa.BigInteger()))
    op.add_column("auth_daily_factors", sa.Column("setup_id", sa.Uuid()))
    op.add_column("auth_daily_factors", sa.Column("setup_cipher", sa.LargeBinary()))
    op.add_column("auth_daily_factors", sa.Column("setup_until", sa.DateTime(timezone=True)))
    op.create_table(
        "authenticator_resets",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("staff_users.id"), nullable=False),
        sa.Column("identity_id", sa.Uuid(), sa.ForeignKey("staff_identities.id"), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
    )
    op.create_index(
        "uq_authenticator_reset_open",
        "authenticator_resets",
        ["identity_id"],
        unique=True,
        postgresql_where=sa.text("completed_at IS NULL"),
    )


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM authenticator_resets) OR EXISTS (
            SELECT 1 FROM auth_daily_factors WHERE shared OR setup_id IS NOT NULL
        ) THEN RAISE EXCEPTION 'preserve shared authenticator and recovery evidence';
        END IF;
    END $$""")
    op.drop_table("authenticator_resets")
    for name in ("shared", "setup_step", "setup_id", "setup_cipher", "setup_until"):
        op.drop_column("auth_daily_factors", name)
