"""inventory_materials_stock_ledger

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-03 09:20:00.000000

Stage I-2 Migration (Material Master, Global Stock Balance, Stock Policies & Ledger):
- Creates sequences `inventory.material_code_seq` (MAT-000001) and
  `inventory.inv_tx_number_seq` (INVTX-000001).
- Creates `inventory.materials` (organization-scoped, immutable generated
  material_code, physical/technical specs, classification flags, is_active).
- Creates `inventory.stock_balances` (strictly one global balance per material,
  UNIQUE(material_id), non-negative on_hand_quantity, version counter).
- Creates `inventory.stock_policies` (one optional global stock threshold record
  per material, UNIQUE(material_id), maximum >= minimum check).
- Creates `inventory.inventory_transactions` (immutable append-only stock ledger
  supporting opening RECEIPT transactions in Stage I-2).
- Strictly excludes: cost fields, SAP fields, ABC class, site/location/storage
  locations, stock transfers, reservations, and Work Order references.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0024"
down_revision: str | Sequence[str] | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create Material Master, Global Stock Balance, Stock Policies, and Ledger tables."""
    # ── 1. Sequences for Concurrency-Safe Code & Transaction Numbering ───────
    op.execute(
        sa.text(
            "CREATE SEQUENCE IF NOT EXISTS inventory.material_code_seq "
            "START WITH 1 INCREMENT BY 1"
        )
    )
    op.execute(
        sa.text(
            "CREATE SEQUENCE IF NOT EXISTS inventory.inv_tx_number_seq "
            "START WITH 1 INCREMENT BY 1"
        )
    )

    # ── 2. Create `inventory.materials` ──────────────────────────────────────
    op.create_table(
        "materials",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("material_code", sa.String(40), nullable=False),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("material_name", sa.String(100), nullable=False),
        sa.Column("description", sa.String(500), nullable=True),
        sa.Column(
            "inventory_type",
            sa.String(20),
            nullable=False,
            server_default=sa.text("'INTERNAL'"),
        ),
        sa.Column(
            "category_id",
            sa.Uuid(),
            sa.ForeignKey("inventory.material_categories.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "material_type",
            sa.String(30),
            nullable=False,
            server_default=sa.text("'SPARE_PART'"),
        ),
        sa.Column(
            "unit_of_measure_id",
            sa.Uuid(),
            sa.ForeignKey("inventory.units_of_measure.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("weight", sa.Numeric(12, 3), nullable=True),
        sa.Column(
            "weight_unit_id",
            sa.Uuid(),
            sa.ForeignKey("inventory.units_of_measure.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("dimensions", sa.String(100), nullable=True),
        sa.Column("lead_time_days", sa.Integer(), nullable=True),
        sa.Column("minimum_order_quantity", sa.Numeric(14, 4), nullable=True),
        sa.Column(
            "technical_specifications",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
        sa.Column(
            "is_critical",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        sa.Column(
            "is_repairable",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        sa.Column(
            "is_hazardous",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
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
        sa.UniqueConstraint("material_code", name="uq_materials_material_code"),
        sa.CheckConstraint(
            "btrim(material_code) <> ''",
            name="ck_materials_material_code_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(material_name) <> ''",
            name="ck_materials_material_name_not_empty",
        ),
        sa.CheckConstraint(
            "material_name = btrim(material_name)",
            name="ck_materials_material_name_trimmed",
        ),
        sa.CheckConstraint(
            "inventory_type IN ('INTERNAL', 'EXTERNAL')",
            name="ck_materials_inventory_type",
        ),
        sa.CheckConstraint(
            "material_type IN ("
            "'SPARE_PART', 'TOOL', 'RAW_MATERIAL', 'CONSUMABLE', "
            "'NON_CONSUMABLE', 'CHEMICAL', 'LUBRICANT', 'OTHER'"
            ")",
            name="ck_materials_material_type",
        ),
        sa.CheckConstraint(
            "weight IS NULL OR weight >= 0",
            name="ck_materials_weight_non_negative",
        ),
        sa.CheckConstraint(
            "lead_time_days IS NULL OR lead_time_days >= 0",
            name="ck_materials_lead_time_non_negative",
        ),
        sa.CheckConstraint(
            "minimum_order_quantity IS NULL OR minimum_order_quantity > 0",
            name="ck_materials_moq_positive",
        ),
        schema="inventory",
    )

    op.create_index(
        "ix_materials_organization_id",
        "materials",
        ["organization_id"],
        schema="inventory",
    )
    op.create_index(
        "ix_materials_org_active",
        "materials",
        ["organization_id", "is_active"],
        schema="inventory",
    )
    op.create_index(
        "ix_materials_org_category",
        "materials",
        ["organization_id", "category_id"],
        schema="inventory",
    )
    op.create_index(
        "ix_materials_org_type",
        "materials",
        ["organization_id", "material_type"],
        schema="inventory",
    )
    op.create_index(
        "ix_materials_org_inventory_type",
        "materials",
        ["organization_id", "inventory_type"],
        schema="inventory",
    )
    op.create_index(
        "ix_materials_org_name_lower",
        "materials",
        ["organization_id", sa.text("lower(material_name)")],
        schema="inventory",
    )

    # ── 3. Create `inventory.stock_balances` (One Global Balance per Material) ─
    op.create_table(
        "stock_balances",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "material_id",
            sa.Uuid(),
            sa.ForeignKey("inventory.materials.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "on_hand_quantity",
            sa.Numeric(14, 4),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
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
        sa.UniqueConstraint("material_id", name="uq_stock_balances_material_id"),
        sa.CheckConstraint(
            "on_hand_quantity >= 0",
            name="ck_stock_balances_on_hand_non_negative",
        ),
        sa.CheckConstraint(
            "version >= 1",
            name="ck_stock_balances_version_positive",
        ),
        schema="inventory",
    )

    # ── 4. Create `inventory.stock_policies` (One Optional Global Policy) ─────
    op.create_table(
        "stock_policies",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "material_id",
            sa.Uuid(),
            sa.ForeignKey("inventory.materials.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("minimum_quantity", sa.Numeric(14, 4), nullable=True),
        sa.Column("maximum_quantity", sa.Numeric(14, 4), nullable=True),
        sa.Column("reorder_point", sa.Numeric(14, 4), nullable=True),
        sa.Column("safety_stock", sa.Numeric(14, 4), nullable=True),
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
        sa.UniqueConstraint("material_id", name="uq_stock_policies_material_id"),
        sa.CheckConstraint(
            "minimum_quantity IS NULL OR minimum_quantity >= 0",
            name="ck_stock_policies_minimum_non_negative",
        ),
        sa.CheckConstraint(
            "maximum_quantity IS NULL OR maximum_quantity >= 0",
            name="ck_stock_policies_maximum_non_negative",
        ),
        sa.CheckConstraint(
            "reorder_point IS NULL OR reorder_point >= 0",
            name="ck_stock_policies_reorder_non_negative",
        ),
        sa.CheckConstraint(
            "safety_stock IS NULL OR safety_stock >= 0",
            name="ck_stock_policies_safety_non_negative",
        ),
        sa.CheckConstraint(
            "minimum_quantity IS NULL OR maximum_quantity IS NULL "
            "OR maximum_quantity >= minimum_quantity",
            name="ck_stock_policies_max_gte_min",
        ),
        schema="inventory",
    )

    # ── 5. Create `inventory.inventory_transactions` (Immutable Ledger) ───────
    op.create_table(
        "inventory_transactions",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("transaction_number", sa.String(40), nullable=False),
        sa.Column(
            "organization_id",
            sa.Uuid(),
            sa.ForeignKey("core.organizations.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "material_id",
            sa.Uuid(),
            sa.ForeignKey("inventory.materials.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("transaction_type", sa.String(20), nullable=False),
        sa.Column("quantity", sa.Numeric(14, 4), nullable=False),
        sa.Column(
            "unit_of_measure_id",
            sa.Uuid(),
            sa.ForeignKey("inventory.units_of_measure.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("reason_code", sa.String(40), nullable=False),
        sa.Column("reason_text", sa.String(500), nullable=True),
        sa.Column(
            "created_by_user_id",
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
        sa.UniqueConstraint("transaction_number", name="uq_inventory_transactions_number"),
        sa.CheckConstraint(
            "btrim(transaction_number) <> ''",
            name="ck_inventory_transactions_number_not_empty",
        ),
        sa.CheckConstraint(
            "transaction_type IN ('RECEIPT', 'ISSUE', 'RETURN', 'ADJUSTMENT')",
            name="ck_inventory_transactions_type",
        ),
        sa.CheckConstraint(
            "quantity > 0",
            name="ck_inventory_transactions_quantity_positive",
        ),
        sa.CheckConstraint(
            "btrim(reason_code) <> ''",
            name="ck_inventory_transactions_reason_code_not_empty",
        ),
        schema="inventory",
    )

    op.create_index(
        "ix_inventory_transactions_org_material_created",
        "inventory_transactions",
        ["organization_id", "material_id", "created_at"],
        schema="inventory",
    )
    op.create_index(
        "ix_inventory_transactions_material_id",
        "inventory_transactions",
        ["material_id"],
        schema="inventory",
    )


def downgrade() -> None:
    """Drop Stage I-2 Inventory tables and sequences."""
    op.drop_index(
        "ix_inventory_transactions_material_id",
        table_name="inventory_transactions",
        schema="inventory",
    )
    op.drop_index(
        "ix_inventory_transactions_org_material_created",
        table_name="inventory_transactions",
        schema="inventory",
    )
    op.drop_table("inventory_transactions", schema="inventory")

    op.drop_table("stock_policies", schema="inventory")
    op.drop_table("stock_balances", schema="inventory")

    op.drop_index("ix_materials_org_name_lower", table_name="materials", schema="inventory")
    op.drop_index("ix_materials_org_inventory_type", table_name="materials", schema="inventory")
    op.drop_index("ix_materials_org_type", table_name="materials", schema="inventory")
    op.drop_index("ix_materials_org_category", table_name="materials", schema="inventory")
    op.drop_index("ix_materials_org_active", table_name="materials", schema="inventory")
    op.drop_index("ix_materials_organization_id", table_name="materials", schema="inventory")
    op.drop_table("materials", schema="inventory")

    op.execute(sa.text("DROP SEQUENCE IF EXISTS inventory.inv_tx_number_seq"))
    op.execute(sa.text("DROP SEQUENCE IF EXISTS inventory.material_code_seq"))
