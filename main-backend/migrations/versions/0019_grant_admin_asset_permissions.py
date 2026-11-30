"""grant_admin_asset_permissions

Revision ID: 0019
Revises: 0018
Create Date: 2026-11-30 12:50:00.000000

Data migration:
- Grants ADMIN complete parity with MANAGER on the Asset Management module by
  idempotently assigning assets.read, assets.create, and assets.update
  (alongside existing assets.documents.read and assets.documents.manage grants).
- Preserves MANAGER, SUPERVISOR, TECHNICIAN, and all unrelated module permissions
  unchanged.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0019"
down_revision: str | Sequence[str] | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Newly added Asset Management grants for ADMIN (0018 already granted documents.*).
ADMIN_ADDED_ASSET_PERMISSIONS: tuple[str, ...] = (
    "assets.read",
    "assets.create",
    "assets.update",
)

# Complete Asset Management permission set mirrored from MANAGER to ADMIN.
ADMIN_COMPLETE_ASSET_PERMISSIONS: tuple[str, ...] = (
    "assets.read",
    "assets.create",
    "assets.update",
    "assets.documents.read",
    "assets.documents.manage",
)


def upgrade() -> None:
    """Idempotently grant ADMIN the complete Manager Asset Management permission set."""
    conn = op.get_bind()
    insert_stmt = sa.text(
        """
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r
        JOIN core.permissions p ON p.code = :perm_code
        WHERE r.code = 'ADMIN'
          AND r.is_system = TRUE
          AND r.organization_id IS NULL
        ON CONFLICT (role_id, permission_id) DO NOTHING;
        """
    )
    for perm_code in ADMIN_COMPLETE_ASSET_PERMISSIONS:
        conn.execute(insert_stmt, {"perm_code": perm_code})


def downgrade() -> None:
    """Revoke only the Asset Management grants added to ADMIN by revision 0019."""
    conn = op.get_bind()
    delete_stmt = sa.text(
        """
        DELETE FROM core.role_permissions
        WHERE role_id IN (
            SELECT id
            FROM core.roles
            WHERE code = 'ADMIN'
              AND is_system = TRUE
              AND organization_id IS NULL
        )
          AND permission_id IN (
            SELECT id
            FROM core.permissions
            WHERE code = :perm_code
        );
        """
    )
    for perm_code in ADMIN_ADDED_ASSET_PERMISSIONS:
        conn.execute(delete_stmt, {"perm_code": perm_code})
