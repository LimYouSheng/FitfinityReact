"""Add encrypted daily authenticator enrollment without extending existing sessions."""

from alembic import op

revision = "20261201_0058"
down_revision = "20261130_0057"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE auth_sessions ADD COLUMN daily_mfa_at timestamptz")
    op.execute("ALTER TABLE auth_sessions ADD COLUMN daily_mfa_request_id uuid")
    op.execute("""CREATE TABLE auth_daily_factors (
        user_id uuid PRIMARY KEY REFERENCES staff_users(id),
        credential_id uuid,
        secret_cipher bytea,
        last_used_step bigint,
        pending_id uuid,
        pending_cipher bytea,
        pending_session_id uuid REFERENCES auth_sessions(id),
        pending_until timestamptz,
        attempts integer NOT NULL DEFAULT 0,
        attempt_window_until timestamptz,
        CONSTRAINT ck_auth_daily_factors_attempt_limit CHECK (attempts BETWEEN 0 AND 6),
        CONSTRAINT ck_auth_daily_factors_active_factor CHECK (
            (credential_id IS NULL AND secret_cipher IS NULL AND last_used_step IS NULL) OR
            (credential_id IS NOT NULL AND secret_cipher IS NOT NULL
             AND last_used_step IS NOT NULL AND last_used_step >= 0)),
        CONSTRAINT ck_auth_daily_factors_pending_factor CHECK (
            (pending_id IS NULL AND pending_cipher IS NULL AND pending_session_id IS NULL
             AND pending_until IS NULL) OR
            (pending_id IS NOT NULL AND pending_cipher IS NOT NULL
             AND pending_session_id IS NOT NULL AND pending_until IS NOT NULL))
    )""")
    op.create_index("ix_auth_daily_factors_pending_until", "auth_daily_factors", ["pending_until"])


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM auth_daily_factors) OR
           EXISTS (SELECT 1 FROM auth_sessions WHERE daily_mfa_at IS NOT NULL) THEN
            RAISE EXCEPTION 'daily MFA state downgrade refused';
        END IF;
    END $$""")
    op.drop_table("auth_daily_factors")
    op.drop_column("auth_sessions", "daily_mfa_request_id")
    op.drop_column("auth_sessions", "daily_mfa_at")
