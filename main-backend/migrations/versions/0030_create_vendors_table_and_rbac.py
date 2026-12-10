"""create_vendors_table_and_rbac

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-10 10:06:00.000000

Create core.vendors table and seed Vendor RBAC permissions for ADMIN and MANAGER.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0030"
down_revision: str | Sequence[str] | None = "0029"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


VENDOR_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "vendors.read",
        "vendors",
        "vendors",
        "read",
        "View vendors directory and details",
        True,
    ),
    (
        "vendors.create",
        "vendors",
        "vendors",
        "create",
        "Create and bulk import vendors",
        True,
    ),
    (
        "vendors.update",
        "vendors",
        "vendors",
        "update",
        "Update vendor details and active status",
        True,
    ),
    (
        "vendors.delete",
        "vendors",
        "vendors",
        "delete",
        "Delete vendors",
        True,
    ),
)

EXPLICIT_FULL_ACCESS_ROLES: tuple[str, ...] = ("ADMIN", "MANAGER")


def upgrade() -> None:
    """Create core.vendors table and seed vendor permissions."""
    op.create_table(
        "vendors",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("vendor_code", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("contact_person", sa.String(length=150), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("phone", sa.String(length=50), nullable=False),
        sa.Column("website", sa.String(length=500), nullable=True),
        sa.Column("address", sa.String(length=500), nullable=False),
        sa.Column("city", sa.String(length=120), nullable=False),
        sa.Column("state", sa.String(length=120), nullable=False),
        sa.Column("country", sa.String(length=120), nullable=False),
        sa.Column("postal_code", sa.String(length=40), nullable=False),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.UniqueConstraint("organization_id", "vendor_code", name="uq_vendors_org_code"),
        schema="core",
    )
    op.create_index(
        "ix_vendors_organization_id",
        "vendors",
        ["organization_id"],
        schema="core",
    )
    op.create_index(
        "ix_vendors_name",
        "vendors",
        ["name"],
        schema="core",
    )

    conn = op.get_bind()
    perm_insert = sa.text(
        """
        INSERT INTO core.permissions (
            code, module_code, resource_code, action_code, description, assignable_to_custom_roles
        )
        VALUES (:code, :module_code, :resource_code, :action_code, :description, :assignable)
        ON CONFLICT (code) DO NOTHING;
        """
    )
    for code, module_code, resource_code, action_code, description, assignable in VENDOR_PERMISSIONS:
        conn.execute(
            perm_insert,
            {
                "code": code,
                "module_code": module_code,
                "resource_code": resource_code,
                "action_code": action_code,
                "description": description,
                "assignable": assignable,
            },
        )

    grant_insert = sa.text(
        """
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r
        CROSS JOIN core.permissions p
        WHERE r.code = :role_code
          AND r.is_system = true
          AND p.code = :perm_code
        ON CONFLICT (role_id, permission_id) DO NOTHING;
        """
    )
    for role_code in EXPLICIT_FULL_ACCESS_ROLES:
        for perm_code, *_ in VENDOR_PERMISSIONS:
            conn.execute(grant_insert, {"role_code": role_code, "perm_code": perm_code})


def downgrade() -> None:
    """Revoke vendor permissions and drop core.vendors table."""
    conn = op.get_bind()
    perm_codes = [p[0] for p in VENDOR_PERMISSIONS]
    delete_grants = sa.text(
        """
        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code = :perm_code
        );
        """
    )
    delete_perm = sa.text("DELETE FROM core.permissions WHERE code = :perm_code;")
    for perm_code in perm_codes:
        conn.execute(delete_grants, {"perm_code": perm_code})
        conn.execute(delete_perm, {"perm_code": perm_code})

    op.drop_index("ix_vendors_name", table_name="vendors", schema="core")
    op.drop_index("ix_vendors_organization_id", table_name="vendors", schema="core")
    op.drop_table("vendors", schema="core")
