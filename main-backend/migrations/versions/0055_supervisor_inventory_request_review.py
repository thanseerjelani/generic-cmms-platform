"""supervisor_inventory_request_review

Revision ID: 0055
Revises: 0054
Create Date: 2026-12-23 10:40:00.000000

Grant built-in SUPERVISOR the inventory view and request-review permissions
needed to receive and act on technician material request notifications.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0055"
down_revision: str | Sequence[str] | None = "0054"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SUPERVISOR_INVENTORY_GRANTS: tuple[str, ...] = (
    "inventory.materials.view",
    "inventory.stock.view",
    "inventory.requests.review",
)


def upgrade() -> None:
    """Idempotently grant SUPERVISOR inventory request review access."""
    conn = op.get_bind()
    grant_insert = sa.text(
        """
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r
        JOIN core.permissions p ON p.code = :perm_code
        WHERE r.code = 'SUPERVISOR'
          AND r.is_system = TRUE
          AND r.organization_id IS NULL
        ON CONFLICT (role_id, permission_id) DO NOTHING;
        """
    )
    for perm_code in SUPERVISOR_INVENTORY_GRANTS:
        conn.execute(grant_insert, {"perm_code": perm_code})


def downgrade() -> None:
    """Revoke SUPERVISOR inventory request review grants from this revision."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions
            WHERE role_id IN (
                SELECT id FROM core.roles
                WHERE code = 'SUPERVISOR'
                  AND is_system = TRUE
                  AND organization_id IS NULL
            )
              AND permission_id IN (
                SELECT id FROM core.permissions
                WHERE code IN (
                    'inventory.materials.view',
                    'inventory.stock.view',
                    'inventory.requests.review'
                )
              );
            """
        )
    )
