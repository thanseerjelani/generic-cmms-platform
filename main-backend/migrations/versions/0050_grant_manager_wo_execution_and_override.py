"""grant_manager_wo_execution_and_override

Revision ID: 0050
Revises: 0049
Create Date: 2026-12-14 15:25:00.000000

Seed ``work_orders.execute_override`` and grant MANAGER full Work Order
execution, verification, and override permissions (start, complete, verify,
execute_override) in addition to existing PM/Assignment/WO permissions.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0050"
down_revision: str | Sequence[str] | None = "0049"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MANAGER_WO_PERMISSIONS: tuple[str, ...] = (
    "work_orders.start",
    "work_orders.complete",
    "work_orders.verify",
    "work_orders.execute_override",
)


def upgrade() -> None:
    """Seed work_orders.execute_override and grant MANAGER full WO execution permissions."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            INSERT INTO core.permissions (
                code, module_code, resource_code, action_code, description,
                assignable_to_custom_roles
            ) VALUES (
                'work_orders.execute_override',
                'work_orders',
                'work_orders',
                'execute_override',
                'Override assignment restriction to execute and complete any scoped Work Order',
                TRUE
            )
            ON CONFLICT (code) DO NOTHING;
            """
        )
    )

    grant_stmt = sa.text(
        """
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r
        JOIN core.permissions p ON p.code = :perm_code
        WHERE r.code = :role_code
          AND r.is_system = TRUE
          AND r.organization_id IS NULL
        ON CONFLICT (role_id, permission_id) DO NOTHING;
        """
    )
    for perm_code in MANAGER_WO_PERMISSIONS:
        conn.execute(grant_stmt, {"role_code": "MANAGER", "perm_code": perm_code})
    conn.execute(
        grant_stmt,
        {"role_code": "ADMIN", "perm_code": "work_orders.execute_override"},
    )


def downgrade() -> None:
    """Revoke MANAGER/ADMIN grants added in 0050 and remove work_orders.execute_override."""
    conn = op.get_bind()
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions rp
            USING core.roles r, core.permissions p
            WHERE rp.role_id = r.id
              AND rp.permission_id = p.id
              AND r.code = 'MANAGER'
              AND r.is_system = TRUE
              AND r.organization_id IS NULL
              AND p.code = ANY(:codes);
            """
        ),
        {"codes": list(MANAGER_WO_PERMISSIONS)},
    )
    conn.execute(
        sa.text(
            """
            DELETE FROM core.role_permissions rp
            USING core.roles r, core.permissions p
            WHERE rp.role_id = r.id
              AND rp.permission_id = p.id
              AND r.code = 'ADMIN'
              AND r.is_system = TRUE
              AND r.organization_id IS NULL
              AND p.code = 'work_orders.execute_override';
            """
        )
    )
    conn.execute(
        sa.text("DELETE FROM core.permissions WHERE code = 'work_orders.execute_override';")
    )
