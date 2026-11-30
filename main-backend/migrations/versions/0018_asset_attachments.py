"""asset_attachments

Revision ID: 0018
Revises: 0017
Create Date: 2026-11-28 16:00:00.000000

Stage AM-4C.1: Creates core.asset_attachments linking assets to core.file_objects,
seeds assets.documents.read and assets.documents.manage permissions, and grants
them to standard roles.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0018"
down_revision: str | Sequence[str] | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW_PERMISSIONS = [
    # (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
    (
        "assets.documents.read",
        "assets",
        "documents",
        "read",
        "View and stream asset document attachments",
        True,
    ),
    (
        "assets.documents.manage",
        "assets",
        "documents",
        "manage",
        "Upload, attach, and detach asset document attachments",
        True,
    ),
]

ROLE_PERMISSIONS_GRANTS = {
    "ADMIN": ["assets.documents.read", "assets.documents.manage"],
    "MANAGER": ["assets.documents.read", "assets.documents.manage"],
    "TECHNICIAN": ["assets.documents.read"],
    "OPERATOR": ["assets.documents.read"],
}


def upgrade() -> None:
    """Create core.asset_attachments table and seed document permissions."""
    # ── 1. Create core.asset_attachments table ────────────────────────────────
    op.create_table(
        "asset_attachments",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "asset_id",
            sa.Uuid(),
            sa.ForeignKey("core.assets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "file_object_id",
            sa.Uuid(),
            sa.ForeignKey("core.file_objects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "category",
            sa.String(50),
            nullable=False,
            server_default=sa.text("'DOCUMENT'"),
        ),
        sa.Column("caption", sa.Text(), nullable=True),
        sa.Column(
            "sort_order",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        schema="core",
    )

    op.create_index(
        "uq_asset_attachments_asset_file",
        "asset_attachments",
        ["asset_id", "file_object_id"],
        unique=True,
        schema="core",
    )

    op.create_index(
        "ix_asset_attachments_asset_id",
        "asset_attachments",
        ["asset_id"],
        schema="core",
    )

    # ── 2. Seed Document Permissions in core.permissions ──────────────────────
    for code, mod, res, act, desc, assignable in NEW_PERMISSIONS:
        op.execute(
            f"""
            INSERT INTO core.permissions (
                code, module_code, resource_code, action_code, description,
                assignable_to_custom_roles
            )
            VALUES ('{code}', '{mod}', '{res}', '{act}', '{desc}', {assignable})
            ON CONFLICT (code) DO NOTHING;
            """
        )

    # ── 3. Map Role Grants ───────────────────────────────────────────────────
    for role_code, perm_codes in ROLE_PERMISSIONS_GRANTS.items():
        for perm_code in perm_codes:
            op.execute(
                f"""
                INSERT INTO core.role_permissions (role_id, permission_id)
                SELECT r.id, p.id
                FROM core.roles r, core.permissions p
                WHERE r.code = '{role_code}' AND p.code = '{perm_code}'
                ON CONFLICT (role_id, permission_id) DO NOTHING;
                """
            )


def downgrade() -> None:
    """Drop asset_attachments table and revoke seeded permissions."""
    # 1. Remove permission grants and permissions
    perm_codes_str = ", ".join(f"'{p[0]}'" for p in NEW_PERMISSIONS)
    op.execute(
        f"""
        DELETE FROM core.role_permissions
        WHERE permission_id IN (
            SELECT id FROM core.permissions WHERE code IN ({perm_codes_str})
        );
        """
    )
    op.execute(f"DELETE FROM core.permissions WHERE code IN ({perm_codes_str});")

    # 2. Drop asset_attachments table
    op.drop_index(
        "ix_asset_attachments_asset_id",
        table_name="asset_attachments",
        schema="core",
    )
    op.drop_index(
        "uq_asset_attachments_asset_file",
        table_name="asset_attachments",
        schema="core",
    )
    op.drop_table("asset_attachments", schema="core")
