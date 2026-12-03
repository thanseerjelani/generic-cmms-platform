"""inventory_drop_supply_chain_columns

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-03 12:22:00.000000

Remove Supply Chain columns (`lead_time_days`, `minimum_order_quantity`) and their
check constraints from `inventory.materials`.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0027"
down_revision: str | Sequence[str] | None = "0026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Drop lead_time_days and minimum_order_quantity from inventory.materials."""
    op.execute(
        sa.text(
            "ALTER TABLE inventory.materials "
            "DROP CONSTRAINT IF EXISTS ck_materials_lead_time_non_negative;"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.materials "
            "DROP CONSTRAINT IF EXISTS ck_materials_moq_positive;"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.materials "
            "DROP COLUMN IF EXISTS lead_time_days, "
            "DROP COLUMN IF EXISTS minimum_order_quantity;"
        )
    )


def downgrade() -> None:
    """Restore lead_time_days and minimum_order_quantity on inventory.materials."""
    op.add_column(
        "materials",
        sa.Column("lead_time_days", sa.Integer(), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "materials",
        sa.Column("minimum_order_quantity", sa.Numeric(14, 4), nullable=True),
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_materials_lead_time_non_negative",
        "materials",
        "lead_time_days IS NULL OR lead_time_days >= 0",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_materials_moq_positive",
        "materials",
        "minimum_order_quantity IS NULL OR minimum_order_quantity > 0",
        schema="inventory",
    )
