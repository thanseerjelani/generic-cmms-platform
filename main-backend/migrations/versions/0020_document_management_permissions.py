"""document_management_permissions

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-02 18:00:00.000000

Data migration: seeds document management permissions with canonical RBAC grants.
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0020"
down_revision: str | Sequence[str] | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW_PERMISSIONS = [
    # (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
    (
        "documents.read",
        "documents",
        "documents",
        "read",
        "View documents and download files",
        True,
    ),
    (
        "documents.create",
        "documents",
        "documents",
        "create",
        "Upload new documents",
        True,
    ),
    (
        "documents.update",
        "documents",
        "documents",
        "update",
        "Update document metadata",
        True,
    ),
    (
        "documents.delete",
        "documents",
        "documents",
        "delete",
        "Delete documents",
        True,
    ),
]

ROLE_PERMISSIONS_ADDITIONS: dict[str, list[str]] = {
    "ADMIN": [
        "documents.read",
        "documents.create",
        "documents.update",
        "documents.delete",
    ],
    "MANAGER": [
        "documents.read",
        "documents.create",
        "documents.update",
        "documents.delete",
    ],
}


def upgrade() -> None:
    """Seed document management permissions and role_permissions."""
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
    """Revoke document management permissions and role_permissions."""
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
