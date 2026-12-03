"""document_metadata_and_relations

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-03 11:05:00.000000

Add document_type, assigned_user_id, vendor_id to core.documents and
create core.document_assets join table for related assets.
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0022"
down_revision: str | Sequence[str] | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add metadata columns and document-asset relationship table."""
    op.execute("""
        ALTER TABLE core.documents
            ADD COLUMN IF NOT EXISTS document_type VARCHAR(30) NOT NULL DEFAULT 'OTHER',
            ADD COLUMN IF NOT EXISTS assigned_user_id UUID
                REFERENCES core.users(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS vendor_id UUID;

        UPDATE core.documents d
        SET document_type = CASE
            WHEN lower(fo.file_name) LIKE '%.pdf' THEN 'PDF'
            WHEN lower(fo.file_name) LIKE '%.docx' THEN 'WORD'
            WHEN lower(fo.file_name) LIKE '%.xlsx' THEN 'XLSX'
            WHEN lower(fo.file_name) LIKE '%.xls' THEN 'XLS'
            WHEN lower(fo.file_name) LIKE '%.csv' THEN 'CSV'
            WHEN lower(fo.file_name) LIKE '%.json' THEN 'JSON'
            WHEN lower(fo.file_name) LIKE '%.txt' THEN 'TXT'
            WHEN lower(fo.file_name) LIKE '%.epub' THEN 'EPUB'
            WHEN lower(fo.file_name) LIKE '%.jpeg' THEN 'JPEG'
            WHEN lower(fo.file_name) LIKE '%.jpg' THEN 'JPG'
            WHEN lower(fo.file_name) LIKE '%.png' THEN 'PNG'
            ELSE 'OTHER'
        END
        FROM core.file_objects fo
        WHERE d.file_object_id = fo.id
          AND d.document_type = 'OTHER';

        CREATE INDEX IF NOT EXISTS ix_documents_document_type
            ON core.documents(document_type);
        CREATE INDEX IF NOT EXISTS ix_documents_assigned_user_id
            ON core.documents(assigned_user_id);
        CREATE INDEX IF NOT EXISTS ix_documents_vendor_id
            ON core.documents(vendor_id);

        CREATE TABLE IF NOT EXISTS core.document_assets (
            document_id UUID NOT NULL REFERENCES core.documents(id) ON DELETE CASCADE,
            asset_id UUID NOT NULL REFERENCES core.assets(id) ON DELETE CASCADE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (document_id, asset_id)
        );

        CREATE INDEX IF NOT EXISTS ix_document_assets_asset_id
            ON core.document_assets(asset_id);
    """)


def downgrade() -> None:
    """Drop document-asset join table and added columns."""
    op.execute("""
        DROP INDEX IF EXISTS core.ix_document_assets_asset_id;
        DROP TABLE IF EXISTS core.document_assets;

        DROP INDEX IF EXISTS core.ix_documents_vendor_id;
        DROP INDEX IF EXISTS core.ix_documents_assigned_user_id;
        DROP INDEX IF EXISTS core.ix_documents_document_type;

        ALTER TABLE core.documents
            DROP COLUMN IF EXISTS vendor_id,
            DROP COLUMN IF EXISTS assigned_user_id,
            DROP COLUMN IF EXISTS document_type;
    """)
