"""asset_management_foundation

Revision ID: 0014
Revises: 0013
Create Date: 2026-11-28 10:00:00.000000

Stage AM-1 Migration:
- Creates core.asset_code_seq sequence for sequential ASSET-XXXXXX formatting.
- Creates core.asset_categories table with case-insensitive unique name constraint per organization.
- Creates core.assets table with classification, hierarchy, physical location, department,
  equipment details, manual dates, performance metrics, and audit columns.
- Creates check constraints for asset levels, operational statuses, criticality, and metrics.
- Creates required performance and lookup indexes.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0014"
down_revision: str | Sequence[str] | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create asset code sequence, asset categories, and asset master tables."""
    # ── 1. Create Sequence core.asset_code_seq ──────────────────────────────
    op.execute(
        sa.text("CREATE SEQUENCE IF NOT EXISTS core.asset_code_seq START WITH 1 INCREMENT BY 1")
    )

    # ── 2. Create core.asset_categories ─────────────────────────────────────
    op.create_table(
        "asset_categories",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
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
        sa.Column(
            "archived_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.CheckConstraint("trim(name) <> ''", name="ck_asset_categories_name_not_empty"),
        schema="core",
    )

    op.create_index(
        "uq_asset_categories_org_name_lower",
        "asset_categories",
        ["organization_id", sa.text("lower(name)")],
        unique=True,
        schema="core",
    )
    op.create_index(
        "ix_asset_categories_organization_id",
        "asset_categories",
        ["organization_id"],
        schema="core",
    )

    # ── 3. Create core.assets ───────────────────────────────────────────────
    op.create_table(
        "assets",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("asset_code", sa.String(40), nullable=False),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "category_id",
            sa.Uuid(),
            sa.ForeignKey("core.asset_categories.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "asset_level",
            sa.String(30),
            nullable=False,
            server_default=sa.text("'UNASSIGNED'"),
        ),
        sa.Column(
            "status",
            sa.String(30),
            nullable=False,
            server_default=sa.text("'ACTIVE'"),
        ),
        sa.Column(
            "parent_asset_id",
            sa.Uuid(),
            sa.ForeignKey("core.assets.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "location_id",
            sa.Uuid(),
            sa.ForeignKey("core.locations.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "department_id",
            sa.Uuid(),
            sa.ForeignKey("core.departments.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("manufacturer", sa.String(120), nullable=True),
        sa.Column("model", sa.String(120), nullable=True),
        sa.Column("serial_number", sa.String(120), nullable=True),
        sa.Column("year_of_manufacture", sa.SmallInteger(), nullable=True),
        sa.Column("criticality_rating", sa.String(20), nullable=True),
        sa.Column("installation_date", sa.Date(), nullable=True),
        sa.Column("commissioning_date", sa.Date(), nullable=True),
        sa.Column("last_maintenance_date", sa.Date(), nullable=True),
        sa.Column("next_maintenance_date", sa.Date(), nullable=True),
        sa.Column("maintenance_type", sa.String(50), nullable=True),
        sa.Column("planned_production_time_hours", sa.Numeric(10, 2), nullable=True),
        sa.Column("ideal_cycle_time_minutes", sa.Numeric(10, 2), nullable=True),
        sa.Column("design_capacity", sa.Numeric(12, 2), nullable=True),
        sa.Column("capacity_unit", sa.String(40), nullable=True),
        sa.Column("technical_specifications", sa.Text(), nullable=True),
        sa.Column(
            "created_by_user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_by_user_id",
            sa.Uuid(),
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
        sa.Column(
            "archived_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.CheckConstraint("parent_asset_id != id", name="ck_assets_parent_not_self"),
        sa.CheckConstraint("trim(name) <> ''", name="ck_assets_name_not_empty"),
        sa.CheckConstraint(
            "asset_level IN ('UNASSIGNED', 'COMPONENT', 'EQUIPMENT', "
            "'STATION', 'LINE', 'AREA', 'PLANT')",
            name="ck_assets_asset_level",
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED')",
            name="ck_assets_status",
        ),
        sa.CheckConstraint(
            "criticality_rating IS NULL OR criticality_rating IN "
            "('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')",
            name="ck_assets_criticality_rating",
        ),
        sa.CheckConstraint(
            "year_of_manufacture IS NULL OR "
            "(year_of_manufacture >= 1900 AND year_of_manufacture <= 2100)",
            name="ck_assets_year_of_manufacture",
        ),
        sa.CheckConstraint(
            "planned_production_time_hours IS NULL OR planned_production_time_hours >= 0",
            name="ck_assets_planned_production_time",
        ),
        sa.CheckConstraint(
            "ideal_cycle_time_minutes IS NULL OR ideal_cycle_time_minutes >= 0",
            name="ck_assets_ideal_cycle_time",
        ),
        sa.CheckConstraint(
            "design_capacity IS NULL OR design_capacity >= 0",
            name="ck_assets_design_capacity",
        ),
        sa.CheckConstraint(
            "design_capacity IS NULL OR capacity_unit IS NOT NULL",
            name="ck_assets_capacity_unit_required",
        ),
        schema="core",
    )

    op.create_index(
        "uq_assets_asset_code_lower",
        "assets",
        [sa.text("lower(asset_code)")],
        unique=True,
        schema="core",
    )
    op.create_index(
        "ix_assets_organization_id",
        "assets",
        ["organization_id"],
        schema="core",
    )
    op.create_index(
        "ix_assets_category_id",
        "assets",
        ["category_id"],
        schema="core",
    )
    op.create_index(
        "ix_assets_parent_asset_id",
        "assets",
        ["parent_asset_id"],
        schema="core",
    )
    op.create_index(
        "ix_assets_location_id",
        "assets",
        ["location_id"],
        schema="core",
    )
    op.create_index(
        "ix_assets_department_id",
        "assets",
        ["department_id"],
        schema="core",
    )
    op.create_index(
        "ix_assets_status",
        "assets",
        ["status"],
        schema="core",
    )
    op.create_index(
        "ix_assets_asset_level",
        "assets",
        ["asset_level"],
        schema="core",
    )
    op.create_index(
        "ix_assets_criticality_rating",
        "assets",
        ["criticality_rating"],
        schema="core",
    )
    op.create_index(
        "ix_assets_archived_at",
        "assets",
        ["archived_at"],
        schema="core",
    )


def downgrade() -> None:
    """Drop asset master table, asset categories, and sequence."""
    op.drop_index("ix_assets_archived_at", table_name="assets", schema="core")
    op.drop_index("ix_assets_criticality_rating", table_name="assets", schema="core")
    op.drop_index("ix_assets_asset_level", table_name="assets", schema="core")
    op.drop_index("ix_assets_status", table_name="assets", schema="core")
    op.drop_index("ix_assets_department_id", table_name="assets", schema="core")
    op.drop_index("ix_assets_location_id", table_name="assets", schema="core")
    op.drop_index("ix_assets_parent_asset_id", table_name="assets", schema="core")
    op.drop_index("ix_assets_category_id", table_name="assets", schema="core")
    op.drop_index("ix_assets_organization_id", table_name="assets", schema="core")
    op.drop_index("uq_assets_asset_code_lower", table_name="assets", schema="core")
    op.drop_table("assets", schema="core")

    op.drop_index(
        "ix_asset_categories_organization_id", table_name="asset_categories", schema="core"
    )
    op.drop_index(
        "uq_asset_categories_org_name_lower", table_name="asset_categories", schema="core"
    )
    op.drop_table("asset_categories", schema="core")

    op.execute(sa.text("DROP SEQUENCE IF EXISTS core.asset_code_seq"))
