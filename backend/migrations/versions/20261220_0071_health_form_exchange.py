"""Group direct permissions and separate health forms from client editing."""

import sqlalchemy as sa
from alembic import op

revision = "20261220_0071"
down_revision = "20261220_0070"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("LOCK TABLE admin_operation_requests, change_requests IN SHARE ROW EXCLUSIVE MODE")
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT FROM admin_operation_requests WHERE status = 'pending')
             OR EXISTS (SELECT FROM change_requests WHERE status = 'pending') THEN
            RAISE EXCEPTION 'Resolve outstanding staff permission requests before upgrading';
          END IF;
        END $$;
    """)
    # One restricted action disables its entire group, including missing legacy rows.
    op.execute("""
        WITH members(area, section) AS (VALUES
            ('clientCreation',1), ('clientDetails',1),
            ('trainerCreation',2), ('trainerDetails',2), ('sessionScheduling',3),
            ('sessionContent',3), ('sessionAcknowledgement',3),
            ('progressReportSharing',3), ('sessionPdfSharing',3)
        )
        INSERT INTO admin_approval_requirements (user_id, area, required)
        SELECT DISTINCT p.user_id, other.area, true
        FROM admin_approval_requirements p JOIN members m ON m.area = p.area
        JOIN members other USING (section) WHERE p.required
        ON CONFLICT (user_id, area) DO UPDATE SET required = true
    """)
    op.execute("""
        UPDATE trainers SET approve_availability = true, approve_session_time = true,
            approve_session_trainer = true, approve_weekly_schedule = true,
            version = version + 1
        WHERE (approve_availability OR approve_session_time OR approve_session_trainer
               OR approve_weekly_schedule)
          AND NOT (approve_availability AND approve_session_time AND approve_session_trainer
                   AND approve_weekly_schedule)
    """)
    op.execute("UPDATE admin_approval_requirements SET required=false WHERE area='assessments'")
    op.add_column(
        "trainers",
        sa.Column(
            "can_exchange_health_forms", sa.Boolean, nullable=False, server_default=sa.true()
        ),
    )


def downgrade():
    op.drop_column("trainers", "can_exchange_health_forms")
