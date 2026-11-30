"""Retain separate immutable signatures without completing or debiting a session."""

from alembic import op

revision = "20261130_0056"
down_revision = "20261130_0055"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    CREATE TABLE session_signoffs (
        id UUID PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        actor_id UUID NOT NULL REFERENCES staff_users(id), actor_name VARCHAR(200) NOT NULL,
        session_id UUID NOT NULL REFERENCES training_sessions(id),
        trainer_id UUID NOT NULL REFERENCES trainers(id), request_key UUID NOT NULL,
        request_sha256 VARCHAR(64) NOT NULL, content_sha256 VARCHAR(64) NOT NULL,
        kind VARCHAR(16) NOT NULL, signer_name VARCHAR(200) NOT NULL,
        signature BYTEA NOT NULL, signature_sha256 VARCHAR(64) NOT NULL,
        CONSTRAINT uq_session_signoffs_actor_id_request_key UNIQUE(actor_id,request_key),
        CONSTRAINT ck_session_signoffs_kind_values CHECK(kind IN ('client','trainer')),
        CONSTRAINT ck_session_signoffs_content_digest CHECK(content_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_session_signoffs_request_digest CHECK(request_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_session_signoffs_signature_digest CHECK(signature_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_session_signoffs_signature_size
            CHECK(octet_length(signature) BETWEEN 1 AND 1000000),
        CONSTRAINT ck_session_signoffs_signer_required CHECK(length(btrim(signer_name)) > 0),
        CONSTRAINT ck_session_signoffs_actor_name_required CHECK(length(btrim(actor_name)) > 0)
    );
    CREATE INDEX ix_session_signoffs_actor_id ON session_signoffs(actor_id);
    CREATE INDEX ix_session_signoffs_session_id ON session_signoffs(session_id);
    CREATE TRIGGER ff_immutable BEFORE UPDATE OR DELETE ON session_signoffs
        FOR EACH ROW EXECUTE FUNCTION ff_immutable();
    """)


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM session_signoffs) THEN
            RAISE EXCEPTION 'populated session signoffs downgrade refused';
        END IF;
    END $$""")
    op.drop_table("session_signoffs")
