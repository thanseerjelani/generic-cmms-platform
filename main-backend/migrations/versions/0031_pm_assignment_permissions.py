"""pm_assignment_permissions

Revision ID: 0031
Revises: 0030
Create Date: 2026-12-08 15:55:00.000000

Phase 2 Core RBAC Migration (PM Assignment Batches & Asset-Level PM Schedules):
- Idempotently seeds the 6 approved granular Phase 2 PM permissions in
  ``core.permissions`` (``module_code = 'pm'``, ``assignable_to_custom_roles = TRUE``):
  1. ``pm.assignments.view``
  2. ``pm.assignments.create``
  3. ``pm.assignments.activate``
  4. ``pm.assignments.pause``
  5. ``pm.assignments.archive``
  6. ``pm.schedules.view``
- Preserves existing legacy ``pm.schedules.read`` and ``pm.schedules.manage``
  permissions and role grants untouched.
- Intentionally omits ``pm.occurrences.*`` permissions (deferred to Phase 3).
- Grants Phase 2 permissions to built-in roles:
  - ADMIN: all 6
  - MANAGER: all 6
  - SUPERVISOR: pm.assignments.view, pm.schedules.view
  - TECHNICIAN: pm.assignments.view, pm.schedules.view
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0031"
down_revision: str | Sequence[str] | None = "0030"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
PHASE2_PM_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "pm.assignments.view",
        "pm",
        "assignments",
        "view",
        "View preventive maintenance assignment batches within permitted scope",
        True,
    ),
    (
        "pm.assignments.create",
        "pm",
        "assignments",
        "create",
        "Create and edit draft preventive maintenance assignment batches",
        True,
    ),
    (
        "pm.assignments.activate",
        "pm",
        "assignments",
        "activate",
        "Validate and activate preventive maintenance assignment batches",
        True,
    ),
    (
        "pm.assignments.pause",
        "pm",
        "assignments",
        "pause",
        "Pause active preventive maintenance assignment batches and child schedules",
        True,
    ),
    (
        "pm.assignments.archive",
        "pm",
        "assignments",
        "archive",
        "Archive preventive maintenance assignment batches while preserving history",
        True,
    ),
    (
        "pm.schedules.view",
        "pm",
        "schedules",
        "view",
        "View asset-level preventive maintenance schedules and checkpoint rules within scope",
        True,
    ),
)

ALL_PHASE2_CODES: tuple[str, ...] = tuple(p[0] for p in PHASE2_PM_PERMISSIONS)
VIEW_ONLY_CODES: tuple[str, ...] = ("pm.assignments.view", "pm.schedules.view")

BUILTIN_ROLE_PM_GRANTS: dict[str, tuple[str, ...]] = {
    "ADMIN": ALL_PHASE2_CODES,
    "MANAGER": ALL_PHASE2_CODES,
    "SUPERVISOR": VIEW_ONLY_CODES,
    "TECHNICIAN": VIEW_ONLY_CODES,
}


def upgrade() -> None:
    """Seed Phase 2 granular PM permissions and grant them to built-in system roles."""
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
    for code, mod, res, act, desc, assignable in PHASE2_PM_PERMISSIONS:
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
    for role_code, perm_codes in BUILTIN_ROLE_PM_GRANTS.items():
        for perm_code in perm_codes:
            conn.execute(
                grant_insert,
                {"role_code": role_code, "perm_code": perm_code},
            )


def downgrade() -> None:
    """Revoke and delete ONLY the 6 Phase 2 PM permissions (preserves legacy pm.schedules.*)."""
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
    for perm_code in ALL_PHASE2_CODES:
        conn.execute(delete_grants, {"perm_code": perm_code})
        conn.execute(delete_perm, {"perm_code": perm_code})
