"""revoke_technician_checklist_permissions

Revision ID: 0049
Revises: 0048
Create Date: 2026-12-11 18:05:00.000000

Revoke checklists.* permissions from the built-in TECHNICIAN system role so
Technicians do not see the Checklist library page in the sidebar or access it.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0049"
down_revision: str | Sequence[str] | None = "0048"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Revoke checklists.* permissions from TECHNICIAN."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions rp
            USING core.roles r, core.permissions p
            WHERE rp.role_id = r.id
              AND rp.permission_id = p.id
              AND r.code = 'TECHNICIAN'
              AND r.is_system = TRUE
              AND r.organization_id IS NULL
              AND p.code LIKE 'checklists.%';
            """
        )
    )


def downgrade() -> None:
    """Restore checklists.templates.view to TECHNICIAN."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            INSERT INTO core.role_permissions (role_id, permission_id)
            SELECT r.id, p.id
            FROM core.roles r
            JOIN core.permissions p ON p.code = 'checklists.templates.view'
            WHERE r.code = 'TECHNICIAN'
              AND r.is_system = TRUE
              AND r.organization_id IS NULL
            ON CONFLICT (role_id, permission_id) DO NOTHING;
            """
        )
    )
