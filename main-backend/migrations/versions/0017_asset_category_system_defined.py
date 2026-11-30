"""asset_category_system_defined

Revision ID: 0017
Revises: 0016
Create Date: 2026-11-28 14:00:00.000000

Stage AM-4B.2: Adds is_system_defined column to core.asset_categories
and provisions the five default system categories for all existing organizations.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0017"
down_revision: str | Sequence[str] | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SYSTEM_CATEGORIES: tuple[dict[str, str], ...] = (
    {
        "name": "Compressors & Pneumatics",
        "description": "Air compressors, pneumatic systems, and compressed air distribution",
    },
    {
        "name": "Conveyor Systems",
        "description": "Belt conveyors, roller systems, and material handling equipment",
    },
    {
        "name": "Production Machinery",
        "description": (
            "CNC machines, assembly lines, molding equipment, and primary production assets"
        ),
    },
    {
        "name": "Quality Control Equipment",
        "description": "Testing equipment, measuring instruments, and quality assurance tools",
    },
    {
        "name": "Utilities & Support Systems",
        "description": (
            "Electrical distribution, water treatment, waste management, and facility utilities"
        ),
    },
)


def upgrade() -> None:
    """Add is_system_defined column and provision system categories for existing organizations."""
    op.add_column(
        "asset_categories",
        sa.Column(
            "is_system_defined",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("FALSE"),
        ),
        schema="core",
    )

    # Provision system categories for every existing organization
    bind = op.get_bind()
    org_res = bind.execute(sa.text("SELECT id FROM core.organizations"))
    org_rows = org_res.fetchall()

    for org_row in org_rows:
        org_id = org_row[0]
        for cat in SYSTEM_CATEGORIES:
            # Check if category with matching normalized name already exists
            existing_res = bind.execute(
                sa.text(
                    "SELECT id, is_system_defined FROM core.asset_categories "
                    "WHERE organization_id = :org_id "
                    "AND lower(btrim(name)) = lower(btrim(:name))"
                ),
                {"org_id": org_id, "name": cat["name"]},
            )
            existing_cat = existing_res.fetchone()

            if existing_cat is not None:
                # Safe adoption: Mark as system-defined if not already;
                # preserve user description and active/archived state.
                cat_id, is_sys = existing_cat[0], existing_cat[1]
                if not is_sys:
                    bind.execute(
                        sa.text(
                            "UPDATE core.asset_categories "
                            "SET is_system_defined = TRUE WHERE id = :cat_id"
                        ),
                        {"cat_id": cat_id},
                    )
            else:
                # Idempotent insert: Provision new system category
                bind.execute(
                    sa.text(
                        "INSERT INTO core.asset_categories ("
                        "  id, organization_id, name, description, "
                        "  is_active, is_system_defined, created_at, updated_at"
                        ") VALUES ("
                        "  gen_random_uuid(), :org_id, :name, :description, "
                        "  TRUE, TRUE, now(), now()"
                        ")"
                    ),
                    {
                        "org_id": org_id,
                        "name": cat["name"],
                        "description": cat["description"],
                    },
                )


def downgrade() -> None:
    """Drop is_system_defined column."""
    op.drop_column("asset_categories", "is_system_defined", schema="core")
