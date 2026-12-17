"""Opt-in Admin authority, constrained to the Admin role and disabled for existing staff."""

import sqlalchemy as sa
from alembic import op

revision = "20261217_0066"
down_revision = "20261215_0065"
branch_labels = None
depends_on = None

_COLUMNS = ("manage_trainer_rates", "manage_remuneration", "manage_trainer_grants")


def upgrade():
    for name in _COLUMNS:
        op.add_column(
            "staff_users", sa.Column(name, sa.Boolean, nullable=False, server_default=sa.false())
        )
    op.create_check_constraint(
        "admin_grants",
        "staff_users",
        "role = 'admin' OR NOT (manage_trainer_rates OR manage_remuneration "
        "OR manage_trainer_grants)",
    )


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM staff_users WHERE manage_trainer_rates
                   OR manage_remuneration OR manage_trainer_grants) THEN
            RAISE EXCEPTION 'revoke delegated Admin permissions before downgrade';
        END IF;
    END $$""")
    op.drop_constraint("admin_grants", "staff_users", type_="check")
    for name in _COLUMNS:
        op.drop_column("staff_users", name)
