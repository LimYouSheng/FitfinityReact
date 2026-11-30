"""Retain bound form exports and immutable original files for reviewed draft imports."""

from alembic import op

revision = "20261130_0057"
down_revision = "20261130_0056"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    CREATE TABLE assessment_pdf_exports (
        id UUID PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        actor_id UUID NOT NULL REFERENCES staff_users(id), actor_name VARCHAR(200) NOT NULL,
        person_id UUID NOT NULL REFERENCES client_people(id), request_key UUID NOT NULL,
        manifest JSONB NOT NULL,
        CONSTRAINT uq_assessment_pdf_exports_actor_id_request_key UNIQUE(actor_id,request_key)
    );
    CREATE TABLE assessment_pdf_imports (
        id UUID PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        actor_id UUID NOT NULL REFERENCES staff_users(id), actor_name VARCHAR(200) NOT NULL,
        person_id UUID NOT NULL REFERENCES client_people(id), request_key UUID NOT NULL,
        request_sha256 VARCHAR(64) NOT NULL, result JSONB NOT NULL,
        CONSTRAINT uq_assessment_pdf_imports_actor_id_request_key UNIQUE(actor_id,request_key),
        CONSTRAINT ck_assessment_pdf_imports_request_digest CHECK(request_sha256 ~ '^[0-9a-f]{64}$')
    );
    CREATE TABLE assessment_pdf_originals (
        id UUID PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        import_id UUID NOT NULL REFERENCES assessment_pdf_imports(id),
        export_id UUID NOT NULL REFERENCES assessment_pdf_exports(id),
        revision_id UUID REFERENCES client_assessment_revisions(id),
        filename VARCHAR(200) NOT NULL, sha256 VARCHAR(64) NOT NULL, content BYTEA NOT NULL,
        CONSTRAINT uq_assessment_pdf_originals_import_id_filename UNIQUE(import_id,filename),
        CONSTRAINT ck_assessment_pdf_originals_pdf_size
            CHECK(octet_length(content) BETWEEN 1 AND 2097152),
        CONSTRAINT ck_assessment_pdf_originals_pdf_digest CHECK(sha256 ~ '^[0-9a-f]{64}$')
    );
    CREATE INDEX ix_assessment_pdf_exports_person_id ON assessment_pdf_exports(person_id);
    CREATE INDEX ix_assessment_pdf_exports_actor_id ON assessment_pdf_exports(actor_id);
    CREATE INDEX ix_assessment_pdf_imports_person_id ON assessment_pdf_imports(person_id);
    CREATE INDEX ix_assessment_pdf_imports_actor_id ON assessment_pdf_imports(actor_id);
    CREATE INDEX ix_assessment_pdf_originals_import_id ON assessment_pdf_originals(import_id);
    CREATE TRIGGER ff_immutable BEFORE UPDATE OR DELETE ON assessment_pdf_exports
        FOR EACH ROW EXECUTE FUNCTION ff_immutable();
    CREATE TRIGGER ff_immutable BEFORE UPDATE OR DELETE ON assessment_pdf_imports
        FOR EACH ROW EXECUTE FUNCTION ff_immutable();
    CREATE TRIGGER ff_immutable BEFORE UPDATE OR DELETE ON assessment_pdf_originals
        FOR EACH ROW EXECUTE FUNCTION ff_immutable();
    """)


def downgrade():
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM assessment_pdf_exports)
           OR EXISTS (SELECT 1 FROM assessment_pdf_imports) THEN
            RAISE EXCEPTION 'populated assessment PDF downgrade refused';
        END IF;
    END $$""")
    op.drop_table("assessment_pdf_originals")
    op.drop_table("assessment_pdf_imports")
    op.drop_table("assessment_pdf_exports")
