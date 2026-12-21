"""inventory_category_material_cascade

Revision ID: 0054
Revises: 0053
Create Date: 2026-12-21 11:30:00.000000

Allow category and material deletes to cascade through dependent inventory rows.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0054"
down_revision: str | Sequence[str] | None = "0053"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_FK_CHANGES: tuple[tuple[str, str, str, str], ...] = (
    (
        "materials",
        "fk_materials_category_id_material_categories",
        "category_id",
        "inventory.material_categories.id",
    ),
    (
        "stock_balances",
        "fk_stock_balances_material_id_materials",
        "material_id",
        "inventory.materials.id",
    ),
    (
        "stock_policies",
        "fk_stock_policies_material_id_materials",
        "material_id",
        "inventory.materials.id",
    ),
    (
        "inventory_transactions",
        "fk_inventory_transactions_material_id_materials",
        "material_id",
        "inventory.materials.id",
    ),
    (
        "stock_requests",
        "fk_stock_requests_material_id",
        "material_id",
        "inventory.materials.id",
    ),
    (
        "tool_issues",
        "fk_tool_issues_material_id_materials",
        "material_id",
        "inventory.materials.id",
    ),
)


def _recreate_fk(
    table: str,
    constraint: str,
    column: str,
    referred: str,
    ondelete: str,
) -> None:
    referred_table, referred_column = referred.split(".")[1], referred.split(".")[2]
    referred_schema = referred.split(".")[0]
    op.drop_constraint(constraint, table, schema="inventory", type_="foreignkey")
    op.create_foreign_key(
        constraint,
        table,
        referred_table,
        [column],
        [referred_column],
        source_schema="inventory",
        referent_schema=referred_schema,
        ondelete=ondelete,
    )


def upgrade() -> None:
    for table, constraint, column, referred in _FK_CHANGES:
        _recreate_fk(table, constraint, column, referred, "CASCADE")


def downgrade() -> None:
    for table, constraint, column, referred in _FK_CHANGES:
        _recreate_fk(table, constraint, column, referred, "RESTRICT")
