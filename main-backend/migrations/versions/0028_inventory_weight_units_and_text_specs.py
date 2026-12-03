"""inventory_weight_units_and_text_specs

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-03 12:40:00.000000

- Adds `unit_type` ('GENERAL' | 'WEIGHT') to `inventory.units_of_measure`, marks KG as
  WEIGHT and seeds additional weight units (G, MG, LB, OZ, TON).
- Converts `inventory.materials.technical_specifications` from JSONB key/value pairs to
  free-text (TEXT, max 5000 chars), preserving existing data as "key: value" lines.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0028"
down_revision: str | Sequence[str] | None = "0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

WEIGHT_UOMS: tuple[tuple[str, str, int], ...] = (
    ("MG", "Milligram", 3),
    ("G", "Gram", 3),
    ("LB", "Pound", 3),
    ("OZ", "Ounce", 3),
    ("TON", "Metric Ton", 3),
)


def upgrade() -> None:
    # ── 1. Unit type on units_of_measure ──────────────────────────────────────
    op.add_column(
        "units_of_measure",
        sa.Column(
            "unit_type",
            sa.String(10),
            nullable=False,
            server_default=sa.text("'GENERAL'"),
        ),
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_units_of_measure_unit_type",
        "units_of_measure",
        "unit_type IN ('GENERAL', 'WEIGHT')",
        schema="inventory",
    )
    op.execute(
        sa.text("UPDATE inventory.units_of_measure SET unit_type = 'WEIGHT' WHERE code = 'KG'")
    )
    for code, name, precision in WEIGHT_UOMS:
        op.execute(
            sa.text(
                "INSERT INTO inventory.units_of_measure "
                "(code, name, decimal_precision, is_active, unit_type) "
                "VALUES (:code, :name, :precision, TRUE, 'WEIGHT') "
                "ON CONFLICT DO NOTHING"
            ).bindparams(code=code, name=name, precision=precision)
        )
        op.execute(
            sa.text(
                "UPDATE inventory.units_of_measure SET unit_type = 'WEIGHT' WHERE code = :code"
            ).bindparams(code=code)
        )

    # ── 2. technical_specifications JSONB -> TEXT ─────────────────────────────
    op.add_column(
        "materials",
        sa.Column("technical_specifications_text", sa.Text(), nullable=True),
        schema="inventory",
    )
    op.execute(
        sa.text(
            """
            UPDATE inventory.materials m
            SET technical_specifications_text = (
                SELECT string_agg(e.key || ': ' || e.value, E'\\n' ORDER BY e.key)
                FROM jsonb_each_text(m.technical_specifications) AS e
            )
            WHERE m.technical_specifications IS NOT NULL
              AND jsonb_typeof(m.technical_specifications) = 'object'
            """
        )
    )
    op.drop_column("materials", "technical_specifications", schema="inventory")
    op.alter_column(
        "materials",
        "technical_specifications_text",
        new_column_name="technical_specifications",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_materials_technical_specifications_length",
        "materials",
        "technical_specifications IS NULL OR char_length(technical_specifications) <= 5000",
        schema="inventory",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_materials_technical_specifications_length",
        "materials",
        schema="inventory",
        type_="check",
    )
    op.add_column(
        "materials",
        sa.Column("technical_specifications_json", sa.dialects.postgresql.JSONB(), nullable=True),
        schema="inventory",
    )
    op.execute(
        sa.text(
            "UPDATE inventory.materials "
            "SET technical_specifications_json = "
            "jsonb_build_object('notes', technical_specifications) "
            "WHERE technical_specifications IS NOT NULL"
        )
    )
    op.drop_column("materials", "technical_specifications", schema="inventory")
    op.alter_column(
        "materials",
        "technical_specifications_json",
        new_column_name="technical_specifications",
        schema="inventory",
    )

    # Re-point materials using seeded weight units back to KG before removing them
    op.execute(
        sa.text(
            "UPDATE inventory.materials SET weight_unit_id = "
            "(SELECT id FROM inventory.units_of_measure WHERE code = 'KG') "
            "WHERE weight_unit_id IN (SELECT id FROM inventory.units_of_measure "
            "WHERE code IN ('MG', 'G', 'LB', 'OZ', 'TON'))"
        )
    )
    op.execute(
        sa.text(
            "DELETE FROM inventory.units_of_measure WHERE code IN ('MG', 'G', 'LB', 'OZ', 'TON') "
            "AND id NOT IN (SELECT unit_of_measure_id FROM inventory.materials) "
            "AND id NOT IN (SELECT unit_of_measure_id FROM inventory.inventory_transactions)"
        )
    )
    op.drop_constraint(
        "ck_units_of_measure_unit_type",
        "units_of_measure",
        schema="inventory",
        type_="check",
    )
    op.drop_column("units_of_measure", "unit_type", schema="inventory")
