"""grant_admin_work_orders_permissions

Revision ID: 0041
Revises: 0040
Create Date: 2026-12-11 15:45:00.000000

Data migration:
- Grants the built-in ADMIN role full Work Orders access (including
  ``work_orders.read``) so Submission History and Work Orders appear for Admins.
  Seeded ADMIN originally omitted these grants in 0002.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041"
down_revision: str | Sequence[str] | None = "0040"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ADMIN_WORK_ORDER_PERMISSIONS: tuple[str, ...] = (
    "work_orders.read",
    "work_orders.create",
    "work_orders.assign",
    "work_orders.approve",
    "work_orders.start",
    "work_orders.complete",
    "work_orders.verify",
    "work_orders.close",
    "work_orders.update",
    "work_orders.cancel",
)


def upgrade() -> None:
    """Idempotently grant ADMIN the complete Work Orders permission set."""
    conn = op.get_bind()
    insert_stmt = sa.text(
        """
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r
        JOIN core.permissions p ON p.code = :perm_code
        WHERE r.code = 'ADMIN'
        ON CONFLICT (role_id, permission_id) DO NOTHING;
        """
    )
    for perm_code in ADMIN_WORK_ORDER_PERMISSIONS:
        conn.execute(insert_stmt, {"perm_code": perm_code})


def downgrade() -> None:
    """Revoke Work Orders grants added to ADMIN by this revision."""
    conn = op.get_bind()
    delete_stmt = sa.text(
        """
        DELETE FROM core.role_permissions
        WHERE role_id IN (
            SELECT id
            FROM core.roles
            WHERE code = 'ADMIN'
        )
          AND permission_id IN (
            SELECT id
            FROM core.permissions
            WHERE code = :perm_code
          );
        """
    )
    for perm_code in ADMIN_WORK_ORDER_PERMISSIONS:
        conn.execute(delete_stmt, {"perm_code": perm_code})
