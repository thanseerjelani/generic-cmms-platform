"""inventory_foundation_reference_rbac

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-02 12:55:00.000000

Stage I-1 Migration (Parts Inventory Foundation, Reference Data & RBAC):
- Creates PostgreSQL schema `inventory`.
- Creates `inventory.material_categories` with organization ownership,
  case-insensitive trimmed name uniqueness, optional description,
  active status, and audit columns.
- Creates `inventory.units_of_measure` and idempotently seeds the 12 approved
  baseline UOMs (PCS, KG, LTR, MTR, SET, BOX, PACK, ROLL, SHEET, TUBE, BOTTLE, CAN).
- Seeds granular Inventory permissions into `core.permissions` and explicitly
  grants full Inventory access to built-in `ADMIN` and `MANAGER` roles without
  altering legacy `inventory.read` / `inventory.issue` assignments or global
  organization/RBAC boundaries.
- Zero cost columns, zero site/location/storage-location tables or FKs.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0020"
down_revision: str | Sequence[str] | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# 12 Approved Baseline Units of Measure: (code, name, decimal_precision)
BASELINE_UOMS: tuple[tuple[str, str, int], ...] = (
    ("PCS", "Pieces", 0),
    ("KG", "Kilogram", 3),
    ("LTR", "Liter", 3),
    ("MTR", "Meter", 2),
    ("SET", "Set", 0),
    ("BOX", "Box", 0),
    ("PACK", "Pack", 0),
    ("ROLL", "Roll", 2),
    ("SHEET", "Sheet", 0),
    ("TUBE", "Tube", 0),
    ("BOTTLE", "Bottle", 0),
    ("CAN", "Can", 0),
)

# Granular Inventory permissions:
# (code, module_code, resource_code, action_code, description, assignable_to_custom_roles)
INVENTORY_PERMISSIONS: tuple[tuple[str, str, str, str, str, bool], ...] = (
    (
        "inventory.materials.view",
        "inventory",
        "materials",
        "view",
        "View materials catalogue, details, categories, and units of measure",
        True,
    ),
    (
        "inventory.materials.create",
        "inventory",
        "materials",
        "create",
        "Create new materials in Parts Inventory",
        True,
    ),
    (
        "inventory.materials.update",
        "inventory",
        "materials",
        "update",
        "Update material master details and planning attributes",
        True,
    ),
    (
        "inventory.materials.activate",
        "inventory",
        "materials",
        "activate",
        "Activate draft or inactive materials",
        True,
    ),
    (
        "inventory.materials.deactivate",
        "inventory",
        "materials",
        "deactivate",
        "Deactivate materials in Parts Inventory",
        True,
    ),
    (
        "inventory.materials.manage_relationships",
        "inventory",
        "materials",
        "manage_relationships",
        "Manage material relationships including compatible assets, teams, and documents",
        True,
    ),
    (
        "inventory.categories.manage",
        "inventory",
        "categories",
        "manage",
        "Create, update, activate, and deactivate material categories",
        True,
    ),
    (
        "inventory.stock.view",
        "inventory",
        "stock",
        "view",
        "View material stock balances, availability, and stock status",
        True,
    ),
    (
        "inventory.stock.receive",
        "inventory",
        "stock",
        "receive",
        "Record material stock receipts",
        True,
    ),
    (
        "inventory.stock.issue",
        "inventory",
        "stock",
        "issue",
        "Record material stock issues",
        True,
    ),
    (
        "inventory.stock.return",
        "inventory",
        "stock",
        "return",
        "Record material stock returns",
        True,
    ),
    (
        "inventory.stock.adjust",
        "inventory",
        "stock",
        "adjust",
        "Perform audited material stock adjustments",
        True,
    ),
    (
        "inventory.transactions.view",
        "inventory",
        "transactions",
        "view",
        "View immutable inventory transaction history ledger",
        True,
    ),
)

EXPLICIT_FULL_ACCESS_ROLES: tuple[str, ...] = ("ADMIN", "MANAGER")


def upgrade() -> None:
    """Create inventory schema, material_categories, units_of_measure, and RBAC grants."""
    conn = op.get_bind()

    # ── 1. Create PostgreSQL schema `inventory` ──────────────────────────────
    op.execute(sa.text("CREATE SCHEMA IF NOT EXISTS inventory"))

    # ── 2. Create `inventory.material_categories` ────────────────────────────
    op.create_table(
        "material_categories",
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
        sa.CheckConstraint(
            "btrim(name) <> ''",
            name="ck_material_categories_name_not_empty",
        ),
        sa.CheckConstraint(
            "name = btrim(name)",
            name="ck_material_categories_name_trimmed",
        ),
        schema="inventory",
    )

    op.create_index(
        "uq_material_categories_org_name_lower",
        "material_categories",
        ["organization_id", sa.text("lower(btrim(name))")],
        unique=True,
        schema="inventory",
    )
    op.create_index(
        "ix_material_categories_organization_id",
        "material_categories",
        ["organization_id"],
        schema="inventory",
    )
    op.create_index(
        "ix_material_categories_org_active",
        "material_categories",
        ["organization_id", "is_active"],
        schema="inventory",
    )

    # ── 3. Create `inventory.units_of_measure` ───────────────────────────────
    op.create_table(
        "units_of_measure",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("code", sa.String(20), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column(
            "decimal_precision",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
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
        sa.UniqueConstraint("code", name="uq_units_of_measure_code"),
        sa.CheckConstraint(
            "btrim(code) <> ''",
            name="ck_units_of_measure_code_not_empty",
        ),
        sa.CheckConstraint(
            "code = upper(btrim(code))",
            name="ck_units_of_measure_code_upper_trimmed",
        ),
        sa.CheckConstraint(
            "btrim(name) <> ''",
            name="ck_units_of_measure_name_not_empty",
        ),
        sa.CheckConstraint(
            "name = btrim(name)",
            name="ck_units_of_measure_name_trimmed",
        ),
        sa.CheckConstraint(
            "decimal_precision >= 0 AND decimal_precision <= 4",
            name="ck_units_of_measure_decimal_precision_range",
        ),
        schema="inventory",
    )

    op.create_index(
        "uq_units_of_measure_code_upper",
        "units_of_measure",
        [sa.text("upper(btrim(code))")],
        unique=True,
        schema="inventory",
    )
    op.create_index(
        "ix_units_of_measure_is_active",
        "units_of_measure",
        ["is_active"],
        schema="inventory",
    )

    # ── 4. Seed 12 Approved Baseline UOMs (idempotent) ───────────────────────
    uom_insert = sa.text(
        """
        INSERT INTO inventory.units_of_measure (code, name, decimal_precision, is_active)
        VALUES (:code, :name, :decimal_precision, TRUE)
        ON CONFLICT (code) DO NOTHING;
        """
    )
    for code, name, precision in BASELINE_UOMS:
        conn.execute(
            uom_insert,
            {"code": code, "name": name, "decimal_precision": precision},
        )

    # ── 5. Seed Granular Inventory Permissions (idempotent) ──────────────────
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
    for code, mod, res, act, desc, assignable in INVENTORY_PERMISSIONS:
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

    # ── 6. Explicitly Grant Full Inventory Access to Built-in ADMIN & MANAGER ─
    # Legacy permissions (inventory.read, inventory.issue) and SUPERVISOR /
    # TECHNICIAN grants are intentionally left untouched in Stage I-1.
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
    for role_code in EXPLICIT_FULL_ACCESS_ROLES:
        for perm_code, *_ in INVENTORY_PERMISSIONS:
            conn.execute(
                grant_insert,
                {"role_code": role_code, "perm_code": perm_code},
            )


def downgrade() -> None:
    """Revoke Stage I-1 Inventory permissions and drop inventory tables/schema."""
    conn = op.get_bind()

    # 1. Remove only the new granular Inventory permissions introduced in 0020
    #    (preserves legacy inventory.read and inventory.issue).
    perm_codes = [p[0] for p in INVENTORY_PERMISSIONS]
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

    # 2. Drop units_of_measure
    op.drop_index(
        "ix_units_of_measure_is_active",
        table_name="units_of_measure",
        schema="inventory",
    )
    op.drop_index(
        "uq_units_of_measure_code_upper",
        table_name="units_of_measure",
        schema="inventory",
    )
    op.drop_table("units_of_measure", schema="inventory")

    # 3. Drop material_categories
    op.drop_index(
        "ix_material_categories_org_active",
        table_name="material_categories",
        schema="inventory",
    )
    op.drop_index(
        "ix_material_categories_organization_id",
        table_name="material_categories",
        schema="inventory",
    )
    op.drop_index(
        "uq_material_categories_org_name_lower",
        table_name="material_categories",
        schema="inventory",
    )
    op.drop_table("material_categories", schema="inventory")

    # 4. Drop inventory schema (non-cascading: fails safely if unexpected objects remain)
    op.execute(sa.text("DROP SCHEMA IF EXISTS inventory"))
