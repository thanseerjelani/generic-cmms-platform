"""milestone8_permissions

Revision ID: 0003
Revises: 0002
Create Date: 2026-10-28 17:45:00.000000

Data migration: seeds Milestone 8 permissions for users.update, teams,
departments, and shifts, with canonical RBAC grants.
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW_PERMISSIONS = [
    # (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
    (
        "users.update",
        "users",
        "users",
        "update",
        "Update user profile and details",
        True,
    ),
    (
        "teams.read",
        "teams",
        "teams",
        "read",
        "View teams and team memberships",
        True,
    ),
    (
        "teams.create",
        "teams",
        "teams",
        "create",
        "Create operational teams",
        True,
    ),
    (
        "teams.update",
        "teams",
        "teams",
        "update",
        "Update operational team details and status",
        True,
    ),
    (
        "teams.manage_members",
        "teams",
        "members",
        "manage",
        "Manage team members and assign team leads",
        True,
    ),
    (
        "departments.read",
        "organization",
        "departments",
        "read",
        "View departments",
        True,
    ),
    (
        "departments.manage",
        "organization",
        "departments",
        "manage",
        "Create and manage departments",
        False,
    ),
    (
        "shifts.read",
        "organization",
        "shifts",
        "read",
        "View operational shifts",
        True,
    ),
    (
        "shifts.manage",
        "organization",
        "shifts",
        "manage",
        "Create and manage operational shifts",
        False,
    ),
]

ROLE_PERMISSIONS_ADDITIONS: dict[str, list[str]] = {
    "ADMIN": [
        "users.update",
        "departments.read",
        "departments.manage",
        "shifts.read",
        "shifts.manage",
    ],
    "MANAGER": [
        "users.update",
        "teams.read",
        "teams.create",
        "teams.update",
        "teams.manage_members",
        "departments.read",
        "shifts.read",
    ],
    "SUPERVISOR": [
        "teams.read",
        "departments.read",
        "shifts.read",
    ],
    "OPERATOR_TECHNICIAN": [
        "teams.read",
    ],
}


def upgrade() -> None:
    """Seed Milestone 8 permissions and role_permissions."""
    # 1. Insert new permissions
    for code, mod, res, act, desc, assignable in NEW_PERMISSIONS:
        op.execute(f"""
            INSERT INTO core.permissions (
                code, module_code, resource_code, action_code, description,
                assignable_to_custom_roles
            )
            VALUES ('{code}', '{mod}', '{res}', '{act}', '{desc}', {assignable})
            ON CONFLICT (code) DO NOTHING;
        """)

    # 2. Grant new permissions to roles
    for role_code, perm_codes in ROLE_PERMISSIONS_ADDITIONS.items():
        for perm_code in perm_codes:
            op.execute(f"""
                INSERT INTO core.role_permissions (role_id, permission_id)
                SELECT r.id, p.id
                FROM core.roles r, core.permissions p
                WHERE r.code = '{role_code}' AND p.code = '{perm_code}'
                ON CONFLICT (role_id, permission_id) DO NOTHING;
            """)


def downgrade() -> None:
    """Revoke Milestone 8 permissions and role_permissions."""
    new_codes_tuple = tuple(p[0] for p in NEW_PERMISSIONS)
    in_clause = ", ".join(f"'{c}'" for c in new_codes_tuple)

    op.execute(f"""
        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code IN ({in_clause})
        );
    """)

    op.execute(f"""
        DELETE FROM core.permissions WHERE code IN ({in_clause});
    """)
