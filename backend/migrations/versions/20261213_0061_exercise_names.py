"""Index names that require Python whitespace or Unicode matching."""

import sqlalchemy as sa
from alembic import op

revision = "20261213_0061"
down_revision = "20261212_0060"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index(
        "ix_exercise_name_exception",
        "exercises",
        ["id"],
        postgresql_where=sa.text("""name COLLATE "C" ~ '[^ -~]|  '"""),
    )


def downgrade():
    op.drop_index("ix_exercise_name_exception", table_name="exercises")
