"""grant_technician_documents_read

Revision ID: 0042
Revises: 0041
Create Date: 2026-12-14 10:25:00.000000

Data migration:
- Grants ``documents.read`` to the built-in TECHNICIAN role so assigned
  documents appear in the technician sidebar and can be viewed.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0042"
down_revision: str | Sequence[str] | None = "0041"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Idempotently grant TECHNICIAN documents.read."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            INSERT INTO core.role_permissions (role_id, permission_id)
            SELECT r.id, p.id
            FROM core.roles r
            JOIN core.permissions p ON p.code = 'documents.read'
            WHERE r.code = 'TECHNICIAN'
            ON CONFLICT (role_id, permission_id) DO NOTHING;
            """
        )
    )


def downgrade() -> None:
    """Revoke TECHNICIAN documents.read granted by this revision."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions
            WHERE role_id IN (
                SELECT id FROM core.roles WHERE code = 'TECHNICIAN'
            )
              AND permission_id IN (
                SELECT id FROM core.permissions WHERE code = 'documents.read'
            );
            """
        )
    )
