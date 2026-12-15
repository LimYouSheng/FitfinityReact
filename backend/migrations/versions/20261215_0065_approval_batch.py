"""Bind immutable trainer approvals to a recoverable Owner batch."""

import sqlalchemy as sa
from alembic import op

revision = "20261215_0065"
down_revision = "20261215_0064"
branch_labels = None
depends_on = None


def _pay_totals(*, early: bool):
    # Preserve the deferred evidence check when allowing fully completed current cycles.
    guard = "approval.cycle_start >" if early else "approval.cycle_end >="
    prefix = "" if early else "closed "
    op.execute(f"""CREATE OR REPLACE FUNCTION ff_pay_totals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; approval remuneration_approvals%ROWTYPE; amount bigint; minutes integer;
    sessions integer;
BEGIN
  IF TG_TABLE_NAME='remuneration_approvals' THEN target:=NEW.id; ELSE target:=NEW.approval_id; END
    IF;
  SELECT * INTO STRICT approval FROM remuneration_approvals WHERE id=target;
  SELECT coalesce(sum(amount_cents),0), coalesce(sum(remuneration_lines.minutes),0), count(*) INTO
    amount,minutes,sessions
    FROM remuneration_lines WHERE approval_id=target;
  IF (amount,minutes,sessions) IS DISTINCT FROM
    (approval.amount_cents,approval.total_minutes,approval.session_count) OR
     {guard} (clock_timestamp() AT TIME ZONE 'Asia/Singapore')::date THEN
    RAISE EXCEPTION '{prefix}pay approval must reconcile with all evidence rows' USING
    ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;""")


def upgrade():
    _pay_totals(early=True)
    op.add_column("remuneration_approvals", sa.Column("batch_id", sa.UUID(), nullable=True))
    op.create_index("ix_remuneration_approvals_batch_id", "remuneration_approvals", ["batch_id"])


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM remuneration_approvals WHERE batch_id IS NOT NULL) THEN
            RAISE EXCEPTION 'approval batch downgrade refused';
        END IF;
    END $$""")
    _pay_totals(early=False)
    op.drop_column("remuneration_approvals", "batch_id")
