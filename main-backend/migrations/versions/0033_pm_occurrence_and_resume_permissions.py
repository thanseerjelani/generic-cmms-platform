"""pm_occurrence_and_resume_permissions

Revision ID: 0033
Revises: 0032
Create Date: 2026-12-09 11:00:00.000000

Phase 3 Core RBAC Migration (PM Occurrences, Calendar Visibility & Batch Resume):
- Adds three granular PM permissions in ``core.permissions``
  (``module_code = 'pm'``, ``assignable_to_custom_roles = TRUE``):
  1. ``pm.occurrences.view`` — View PM occurrences and calendar/agenda entries within
     permitted scope.
  2. ``pm.occurrences.view_scoped`` — View all PM occurrences/calendar items within permitted
     organization/location scope (as opposed to personal/team ASSIGNED_ONLY visibility).
  3. ``pm.assignments.resume`` — Resume paused PM assignment batches and trigger approved D9
     catch-up evaluation.
- Explicit built-in role grants:
  - ADMIN: pm.occurrences.view, pm.occurrences.view_scoped, pm.assignments.resume
  - MANAGER: pm.occurrences.view, pm.occurrences.view_scoped, pm.assignments.resume
  - SUPERVISOR: pm.occurrences.view, pm.occurrences.view_scoped
  - TECHNICIAN: pm.occurrences.view (assigned-only visibility preserved)
- Preserves all prior migrations (0030-0032) and legacy pm.schedules.* permissions unchanged.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0033"
down_revision: str | Sequence[str] | None = "0032"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PHASE3_PM_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "pm.occurrences.view",
        "pm",
        "occurrences",
        "view",
        "View preventive maintenance occurrences and calendar entries within permitted scope",
        True,
    ),
    (
        "pm.occurrences.view_scoped",
        "pm",
        "occurrences",
        "view_scoped",
        "View all preventive maintenance occurrences and calendar entries within permitted "
        "organization/location scope",
        True,
    ),
    (
        "pm.assignments.resume",
        "pm",
        "assignments",
        "resume",
        "Resume paused preventive maintenance assignment batches with approved catch-up",
        True,
    ),
)

ALL_PHASE3_CODES: tuple[str, ...] = tuple(p[0] for p in PHASE3_PM_PERMISSIONS)

BUILTIN_ROLE_PHASE3_GRANTS: dict[str, tuple[str, ...]] = {
    "ADMIN": ALL_PHASE3_CODES,
    "MANAGER": ALL_PHASE3_CODES,
    "SUPERVISOR": ("pm.occurrences.view", "pm.occurrences.view_scoped"),
    "TECHNICIAN": ("pm.occurrences.view",),
}


def upgrade() -> None:
    """Seed Phase 3 PM occurrence and resume permissions and grant to built-in roles."""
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
    for code, mod, res, act, desc, assignable in PHASE3_PM_PERMISSIONS:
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
    for role_code, perm_codes in BUILTIN_ROLE_PHASE3_GRANTS.items():
        for perm_code in perm_codes:
            conn.execute(
                grant_insert,
                {"role_code": role_code, "perm_code": perm_code},
            )


def downgrade() -> None:
    """Revoke and delete ONLY the 3 Phase 3 PM permissions introduced in 0033."""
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
    for perm_code in ALL_PHASE3_CODES:
        conn.execute(delete_grants, {"perm_code": perm_code})
        conn.execute(delete_perm, {"perm_code": perm_code})
