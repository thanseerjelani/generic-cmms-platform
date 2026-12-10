"""pm_scoped_view_permissions

Revision ID: 0032
Revises: 0031
Create Date: 2026-12-08 16:18:00.000000

Phase 2 Closeout Core RBAC Migration (Explicit Scoped-View PM Permissions):
- Adds two granular PM scoped-view permissions in ``core.permissions``
  (``module_code = 'pm'``, ``assignable_to_custom_roles = TRUE``):
  1. ``pm.assignments.view_scoped``
  2. ``pm.schedules.view_scoped``
- Grants both permissions to built-in ``ADMIN``, ``MANAGER``, and ``SUPERVISOR``
  roles while keeping ``TECHNICIAN`` strictly on ``pm.assignments.view`` and
  ``pm.schedules.view`` (assigned-only visibility).
- Eliminates any reliance on unrelated permissions (such as ``users.read``) or
  hardcoded role names when distinguishing location-scoped visibility from
  assigned-only visibility.
- Preserves migrations ``0030`` and ``0031`` and legacy ``pm.schedules.*``
  permissions completely unchanged.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0032"
down_revision: str | Sequence[str] | None = "0031"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCOPED_VIEW_PM_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "pm.assignments.view_scoped",
        "pm",
        "assignments",
        "view_scoped",
        "View all PM assignment batches within permitted organization/location scope",
        True,
    ),
    (
        "pm.schedules.view_scoped",
        "pm",
        "schedules",
        "view_scoped",
        "View all asset-level PM schedules within permitted organization/location scope",
        True,
    ),
)

SCOPED_VIEW_CODES: tuple[str, ...] = tuple(p[0] for p in SCOPED_VIEW_PM_PERMISSIONS)
SCOPED_VIEW_ROLES: tuple[str, ...] = ("ADMIN", "MANAGER", "SUPERVISOR")


def upgrade() -> None:
    """Seed explicit PM scoped-view permissions and grant to ADMIN, MANAGER, SUPERVISOR."""
    conn = op.get_bind()

    perm_insert = sa.text(
        """
        INSERT INTO core.permissions (
            code, module_code, resource_code, action_code, description,
            assignable_to_custom_roles
        )
        VALUES (
            :code, :module_code, :resource_code, :action_code, :description,
            :assignable
        )
        ON CONFLICT (code) DO NOTHING;
        """
    )
    for code, mod, res, act, desc, assignable in SCOPED_VIEW_PM_PERMISSIONS:
        conn.execute(
            perm_insert,
            {
                "code": code,
                "module_code": mod,
                "resource_code": res,
                "action_code": act,
                "description": desc,
                "assignable": assignable,
            },
        )

    grant_insert = sa.text(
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
    for role_code in SCOPED_VIEW_ROLES:
        for perm_code in SCOPED_VIEW_CODES:
            conn.execute(
                grant_insert,
                {"role_code": role_code, "perm_code": perm_code},
            )


def downgrade() -> None:
    """Remove only the 2 scoped-view PM permissions introduced in 0032."""
    conn = op.get_bind()

    delete_grants = sa.text(
        """
        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code = :perm_code
        );
        """
    )
    delete_perm = sa.text("DELETE FROM core.permissions WHERE code = :perm_code;")
    for perm_code in SCOPED_VIEW_CODES:
        conn.execute(delete_grants, {"perm_code": perm_code})
        conn.execute(delete_perm, {"perm_code": perm_code})
