"""Inventory Stage I-4: Material Compatible Assets & Material Documents.

Additive reversible migration on top of revision 0025:
- Creates ``inventory.material_compatible_assets`` (M:N link between
  ``inventory.materials`` and ``core.assets`` with unique ``(material_id, asset_id)``,
  organization scoping, optional compatibility note, and actor/timestamp audit fields).
- Creates ``inventory.material_documents`` (M:N link between
  ``inventory.materials`` and shared ``core.file_objects`` with ``ON DELETE RESTRICT``
  so shared files cannot be deleted while referenced by a Material, optional
  ``document_type`` / ``caption`` / ``sort_order``, and actor/timestamp audit fields).

Strict Stage I-4 exclusions: no Work Order tables/columns, no vendor/supplier tables,
no team relationship tables, no site/location columns, no cost/SAP/ABC columns.

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-03
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0026"
down_revision: str | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # -------------------------------------------------------------------------
    # 1. inventory.material_compatible_assets
    # -------------------------------------------------------------------------
    op.create_table(
        "material_compatible_assets",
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
            sa.ForeignKey("core.organizations.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "material_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("inventory.materials.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "asset_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("core.assets.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("compatibility_note", sa.String(length=500), nullable=True),
        sa.Column(
            "created_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "material_id",
            "asset_id",
            name="uq_material_compatible_assets_material_asset",
        ),
        sa.CheckConstraint(
            "compatibility_note IS NULL OR "
            "(btrim(compatibility_note) <> '' AND compatibility_note = btrim(compatibility_note))",
            name="ck_material_compatible_assets_note_trimmed",
        ),
        schema="inventory",
    )
    op.create_index(
        "ix_material_compatible_assets_org_material",
        "material_compatible_assets",
        ["organization_id", "material_id"],
        unique=False,
        schema="inventory",
    )
    op.create_index(
        "ix_material_compatible_assets_org_asset",
        "material_compatible_assets",
        ["organization_id", "asset_id"],
        unique=False,
        schema="inventory",
    )

    # -------------------------------------------------------------------------
    # 2. inventory.material_documents
    # -------------------------------------------------------------------------
    op.create_table(
        "material_documents",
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
            sa.ForeignKey("core.organizations.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "material_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("inventory.materials.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "file_object_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("core.file_objects.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "document_type",
            sa.String(length=50),
            server_default=sa.text("'DOCUMENT'"),
            nullable=False,
        ),
        sa.Column("caption", sa.String(length=500), nullable=True),
        sa.Column(
            "sort_order",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "created_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "material_id",
            "file_object_id",
            name="uq_material_documents_material_file",
        ),
        sa.CheckConstraint(
            "btrim(document_type) <> '' AND document_type = btrim(document_type)",
            name="ck_material_documents_type_trimmed",
        ),
        sa.CheckConstraint(
            "caption IS NULL OR (btrim(caption) <> '' AND caption = btrim(caption))",
            name="ck_material_documents_caption_trimmed",
        ),
        sa.CheckConstraint(
            "sort_order >= 0",
            name="ck_material_documents_sort_order_non_negative",
        ),
        schema="inventory",
    )
    op.create_index(
        "ix_material_documents_org_material",
        "material_documents",
        ["organization_id", "material_id"],
        unique=False,
        schema="inventory",
    )
    op.create_index(
        "ix_material_documents_file_object_id",
        "material_documents",
        ["file_object_id"],
        unique=False,
        schema="inventory",
    )


def downgrade() -> None:
    op.drop_index(
        "ix_material_documents_file_object_id",
        table_name="material_documents",
        schema="inventory",
    )
    op.drop_index(
        "ix_material_documents_org_material",
        table_name="material_documents",
        schema="inventory",
    )
    op.drop_table("material_documents", schema="inventory")

    op.drop_index(
        "ix_material_compatible_assets_org_asset",
        table_name="material_compatible_assets",
        schema="inventory",
    )
    op.drop_index(
        "ix_material_compatible_assets_org_material",
        table_name="material_compatible_assets",
        schema="inventory",
    )
    op.drop_table("material_compatible_assets", schema="inventory")
