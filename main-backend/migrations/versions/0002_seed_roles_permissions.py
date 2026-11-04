"""seed_roles_permissions

Revision ID: 0002
Revises: 0001
Create Date: 2026-10-28 14:15:00.000000

Data migration: seeds the 4 built-in system roles, the initial 24 permissions,
and the role-to-permission grants matrix.
"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ROLES = [
    (
        "ADMIN",
        "Admin",
        "Organization/system configuration, workflow/node configuration, and access-control configuration.",
        True,
    ),
    (
        "MANAGER",
        "Manager",
        "Day-to-day operational management across enabled maintenance modules.",
        True,
    ),
    (
        "SUPERVISOR",
        "Supervisor",
        "Team coordination, assignment, review, and verification within granted scope.",
        True,
    ),
    (
        "OPERATOR_TECHNICIAN",
        "Operator/Technician",
        "Performs assigned operational and maintenance work.",
        True,
    ),
]

PERMISSIONS = [
    # (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
    ("organization.profile.read", "organization", "profile", "read", "View organization profile", False),
    ("organization.profile.manage", "organization", "profile", "manage", "Manage organization profile", False),
    ("organization.settings.manage", "organization", "settings", "manage", "Manage organization settings", False),
    ("rbac.roles.manage", "rbac", "roles", "manage", "Define and assign roles", False),
    ("rbac.permissions.read", "rbac", "permissions", "read", "View permissions catalogue", False),
    ("users.read", "users", "users", "read", "View users in organization", True),
    ("users.invite", "users", "users", "invite", "Invite new users", True),
    ("users.assign_roles", "users", "roles", "assign", "Assign permitted roles to users", False),
    ("users.deactivate", "users", "users", "deactivate", "Deactivate or suspend users", False),
    ("work_orders.read", "work_orders", "work_orders", "read", "View work orders", True),
    ("work_orders.create", "work_orders", "work_orders", "create", "Create work orders", True),
    ("work_orders.assign", "work_orders", "work_orders", "assign", "Assign work orders", True),
    ("work_orders.approve", "work_orders", "work_orders", "approve", "Approve work orders", True),
    ("work_orders.start", "work_orders", "work_orders", "start", "Start execution of work order", True),
    ("work_orders.complete", "work_orders", "work_orders", "complete", "Mark work order as completed", True),
    ("work_orders.verify", "work_orders", "work_orders", "verify", "Verify completed work order", True),
    ("work_orders.close", "work_orders", "work_orders", "close", "Close work order", True),
    ("assets.read", "assets", "assets", "read", "View assets", True),
    ("assets.create", "assets", "assets", "create", "Create assets", True),
    ("assets.update", "assets", "assets", "update", "Update assets", True),
    ("pm.schedules.read", "pm", "schedules", "read", "View PM schedules", True),
    ("pm.schedules.manage", "pm", "schedules", "manage", "Create and manage PM schedules", True),
    ("inventory.read", "inventory", "inventory", "read", "View inventory items", True),
    ("inventory.issue", "inventory", "inventory", "issue", "Issue inventory parts", True),
]

ROLE_PERMISSIONS_MATRIX: dict[str, list[str]] = {
    "ADMIN": [
        "organization.profile.read",
        "organization.profile.manage",
        "organization.settings.manage",
        "rbac.roles.manage",
        "rbac.permissions.read",
        "users.read",
        "users.invite",
        "users.assign_roles",
        "users.deactivate",
    ],
    "MANAGER": [
        "organization.profile.read",
        "rbac.permissions.read",
        "users.read",
        "users.invite",
        "users.assign_roles",
        "users.deactivate",
        "work_orders.read",
        "work_orders.create",
        "work_orders.assign",
        "work_orders.approve",
        "work_orders.close",
        "assets.read",
        "assets.create",
        "assets.update",
        "pm.schedules.read",
        "pm.schedules.manage",
        "inventory.read",
        "inventory.issue",
    ],
    "SUPERVISOR": [
        "users.read",
        "work_orders.read",
        "work_orders.create",
        "work_orders.assign",
        "work_orders.approve",
        "work_orders.start",
        "work_orders.complete",
        "work_orders.verify",
        "work_orders.close",
        "assets.read",
        "assets.update",
        "pm.schedules.read",
        "inventory.read",
        "inventory.issue",
    ],
    "OPERATOR_TECHNICIAN": [
        "work_orders.read",
        "work_orders.create",
        "work_orders.start",
        "work_orders.complete",
        "assets.read",
        "pm.schedules.read",
        "inventory.read",
    ],
}


def upgrade() -> None:
    """Seed roles, permissions, and role_permissions."""
    # 1. Insert 4 built-in roles
    for code, name, description, is_system in ROLES:
        op.execute(f"""
            INSERT INTO core.roles (code, name, description, is_system, is_active)
            VALUES ('{code}', '{name}', '{description}', {is_system}, TRUE)
            ON CONFLICT (code) DO NOTHING;
        """)

    # 2. Insert 24 permissions
    for code, mod, res, act, desc, assignable in PERMISSIONS:
        op.execute(f"""
            INSERT INTO core.permissions (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
            VALUES ('{code}', '{mod}', '{res}', '{act}', '{desc}', {assignable})
            ON CONFLICT (code) DO NOTHING;
        """)

    # 3. Insert role_permissions mappings
    for role_code, perm_codes in ROLE_PERMISSIONS_MATRIX.items():
        for perm_code in perm_codes:
            op.execute(f"""
                INSERT INTO core.role_permissions (role_id, permission_id)
                SELECT r.id, p.id
                FROM core.roles r, core.permissions p
                WHERE r.code = '{role_code}' AND p.code = '{perm_code}'
                ON CONFLICT (role_id, permission_id) DO NOTHING;
            """)


def downgrade() -> None:
    """Remove seeded role permissions, permissions, and system roles."""
    op.execute("""
        DELETE FROM core.role_permissions
        WHERE role_id IN (SELECT id FROM core.roles WHERE is_system = TRUE);
    """)
    op.execute("DELETE FROM core.permissions;")
    op.execute("DELETE FROM core.roles WHERE is_system = TRUE;")
