"""supervisor_pm_assignment_permissions

Revision ID: 0047
Revises: 0046
Create Date: 2026-12-11 14:15:00.000000

Grant PM assignment creation, activation, and pause permissions to the
built-in SUPERVISOR system role so Admin, Manager, and Supervisor can all
create and activate PM Assignments.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0047"
down_revision: str | Sequence[str] | None = "0046"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SUPERVISOR_PM_GRANTS: tuple[str, ...] = (
    "pm.assignments.create",
    "pm.assignments.activate",
    "pm.assignments.pause",
)


def upgrade() -> None:
    """Grant PM assignment create/activate/pause permissions to SUPERVISOR."""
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
    for perm_code in SUPERVISOR_PM_GRANTS:
        conn.execute(grant_insert, {"perm_code": perm_code})


def downgrade() -> None:
    """Revoke PM assignment create/activate/pause permissions from SUPERVISOR."""
    conn = op.get_bind()
    revoke_stmt = sa.text(
        """
        DELETE FROM core.role_permissions rp
        USING core.roles r, core.permissions p
        WHERE rp.role_id = r.id
          AND rp.permission_id = p.id
          AND r.code = 'SUPERVISOR'
          AND r.is_system = TRUE
          AND r.organization_id IS NULL
          AND p.code = :perm_code;
        """
    )
    for perm_code in SUPERVISOR_PM_GRANTS:
        conn.execute(revoke_stmt, {"perm_code": perm_code})
