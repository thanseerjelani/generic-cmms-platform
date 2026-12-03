"""create_documents_table

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-02 18:05:00.000000

Create documents table for document management module.
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0021"
down_revision: str | Sequence[str] | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create documents table."""
    op.execute("""
        CREATE TABLE core.documents (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,
            file_object_id UUID NOT NULL UNIQUE REFERENCES core.file_objects(id) ON DELETE CASCADE,
            title VARCHAR(255) NOT NULL,
            description TEXT,
            category VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
            tags TEXT,
            uploaded_by UUID REFERENCES core.users(id) ON DELETE SET NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE INDEX ix_documents_organization_id ON core.documents(organization_id);
        CREATE INDEX ix_documents_uploaded_by ON core.documents(uploaded_by);
    """)


def downgrade() -> None:
    """Drop documents table."""
    op.execute("""
        DROP INDEX IF EXISTS core.ix_documents_organization_id;
        DROP INDEX IF EXISTS core.ix_documents_uploaded_by;
        DROP TABLE IF EXISTS core.documents;
    """)
