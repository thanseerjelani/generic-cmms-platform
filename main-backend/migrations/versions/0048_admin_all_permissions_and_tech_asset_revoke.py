"""admin_all_permissions_and_tech_asset_revoke

Revision ID: 0048
Revises: 0047
Create Date: 2026-12-11 16:45:00.000000

- Grant all existing permissions in core.permissions to the built-in ADMIN system role
  (leaves MANAGER and SUPERVISOR permissions unchanged).
- Revoke all assets.* permissions from the built-in TECHNICIAN system role so the
  Assets module is hidden from Technicians and blocked on the backend.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0048"
down_revision: str | Sequence[str] | None = "0047"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Grant all permissions to ADMIN and revoke assets.* from TECHNICIAN."""
    conn = op.get_bind()

    conn.execute(
        sa.text(
            """
            INSERT INTO core.role_permissions (role_id, permission_id)
            SELECT r.id, p.id
            FROM core.roles r
            CROSS JOIN core.permissions p
            WHERE r.code = 'ADMIN'
              AND r.is_system = TRUE
              AND r.organization_id IS NULL
            ON CONFLICT (role_id, permission_id) DO NOTHING;
            """
        )
    )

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
              AND p.code LIKE 'assets.%';
            """
        )
    )


def downgrade() -> None:
    """Restore assets.read to TECHNICIAN."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            INSERT INTO core.role_permissions (role_id, permission_id)
            SELECT r.id, p.id
            FROM core.roles r
            JOIN core.permissions p ON p.code = 'assets.read'
            WHERE r.code = 'TECHNICIAN'
              AND r.is_system = TRUE
              AND r.organization_id IS NULL
            ON CONFLICT (role_id, permission_id) DO NOTHING;
            """
        )
    )
