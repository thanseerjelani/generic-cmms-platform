"""team_admin_and_invitation_policy

Revision ID: 0004
Revises: 0003
Create Date: 2026-10-30 15:30:00.000000

Data migration:
- Grants teams.read, teams.create, teams.update, teams.manage_members to ADMIN.
- Ensures teams permissions remain assigned to MANAGER.
- Removes users.invite from MANAGER and all non-Admin roles.
- Preserves users.invite exclusively for ADMIN.
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ADMIN_TEAM_PERMISSIONS = [
    "teams.read",
    "teams.create",
    "teams.update",
    "teams.manage_members",
]


def upgrade() -> None:
    """Grant team permissions to ADMIN and revoke invitation permissions from non-Admin roles."""
    # 1. Grant teams permissions to ADMIN
    for perm_code in ADMIN_TEAM_PERMISSIONS:
        op.execute(f"""
            INSERT INTO core.role_permissions (role_id, permission_id)
            SELECT r.id, p.id
            FROM core.roles r, core.permissions p
            WHERE r.code = 'ADMIN' AND p.code = '{perm_code}'
            ON CONFLICT (role_id, permission_id) DO NOTHING;
        """)

    # 2. Ensure MANAGER retains teams permissions (idempotent)
    for perm_code in ADMIN_TEAM_PERMISSIONS:
        op.execute(f"""
            INSERT INTO core.role_permissions (role_id, permission_id)
            SELECT r.id, p.id
            FROM core.roles r, core.permissions p
            WHERE r.code = 'MANAGER' AND p.code = '{perm_code}'
            ON CONFLICT (role_id, permission_id) DO NOTHING;
        """)

    # 3. Remove users.invite from MANAGER and any other non-Admin role
    op.execute("""
        DELETE FROM core.role_permissions
        WHERE permission_id = (SELECT id FROM core.permissions WHERE code = 'users.invite')
          AND role_id != (SELECT id FROM core.roles WHERE code = 'ADMIN');
    """)


def downgrade() -> None:
    """Revert team permissions from ADMIN and restore users.invite to MANAGER."""
    # 1. Remove teams permissions from ADMIN
    for perm_code in ADMIN_TEAM_PERMISSIONS:
        op.execute(f"""
            DELETE FROM core.role_permissions
            WHERE role_id = (SELECT id FROM core.roles WHERE code = 'ADMIN')
              AND permission_id = (SELECT id FROM core.permissions WHERE code = '{perm_code}');
        """)

    # 2. Restore users.invite to MANAGER
    op.execute("""
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r, core.permissions p
        WHERE r.code = 'MANAGER' AND p.code = 'users.invite'
        ON CONFLICT (role_id, permission_id) DO NOTHING;
    """)
