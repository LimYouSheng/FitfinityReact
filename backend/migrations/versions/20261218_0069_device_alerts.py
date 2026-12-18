"""Opt-in devices, an operator-only switch and the private email initiator."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "20261218_0069"
down_revision = "20261218_0068"
branch_labels = None
depends_on = None


def upgrade():
    # Existing notices have no live event. Capture the top-level transaction even in savepoints.
    op.add_column("messages", sa.Column("delivery_xid", sa.BigInteger()))
    op.alter_column(
        "messages", "delivery_xid", server_default=sa.text("pg_current_xact_id()::text::bigint")
    )
    op.create_index("ix_messages_delivery_xid", "messages", ["delivery_xid"])
    op.create_table(
        "push_devices",
        sa.Column("endpoint_hash", sa.String(64), primary_key=True),
        sa.Column(
            "session_id",
            sa.Uuid(),
            sa.ForeignKey("auth_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("binding", sa.Uuid(), unique=True, nullable=False),
        sa.Column("sealed", sa.LargeBinary(), nullable=False),
    )
    op.create_index("ix_push_devices_session_id", "push_devices", ["session_id"])
    op.create_table(
        "push_policy",
        sa.Column("singleton", sa.Boolean(), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("events", JSONB(), nullable=False),
        sa.CheckConstraint("singleton", name="singleton"),
    )
    op.execute("INSERT INTO push_policy VALUES (true, false, '{}'::jsonb)")
    op.add_column(
        "email_deliveries", sa.Column("initiator_id", sa.Uuid(), sa.ForeignKey("staff_users.id"))
    )


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM push_policy WHERE enabled)
            OR EXISTS (SELECT 1 FROM push_devices)
            OR EXISTS (SELECT 1 FROM email_deliveries WHERE initiator_id IS NOT NULL) THEN
            RAISE EXCEPTION 'review and retire notification evidence before downgrade';
        END IF;
    END $$""")
    op.drop_column("messages", "delivery_xid")
    op.drop_column("email_deliveries", "initiator_id")
    op.drop_table("push_devices")
    op.drop_table("push_policy")
