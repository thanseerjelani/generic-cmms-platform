"""asset_category_name_normalization

Revision ID: 0015
Revises: 0014
Create Date: 2026-11-28 11:30:00.000000

Stage AM-1.1 Hardening Migration:
- Strengthens core.asset_categories uniqueness with lower(btrim(name)) to prevent
  visually duplicate categories differing only in leading/trailing whitespace.
- Adds check constraint ck_asset_categories_name_trimmed enforcing stored names are trimmed.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0015"
down_revision: str | Sequence[str] | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Harden category name uniqueness index and add trimmed constraint."""
    # 1. Drop existing lower(name) unique index
    op.drop_index(
        "uq_asset_categories_org_name_lower",
        table_name="asset_categories",
        schema="core",
    )

    # 2. Re-create unique index with lower(btrim(name))
    op.create_index(
        "uq_asset_categories_org_name_lower",
        "asset_categories",
        ["organization_id", sa.text("lower(btrim(name))")],
        unique=True,
        schema="core",
    )

    # 3. Add check constraint to ensure stored names are trimmed
    op.create_check_constraint(
        "name_trimmed",
        "asset_categories",
        "name = trim(name)",
        schema="core",
    )


def downgrade() -> None:
    """Revert category name index to lower(name) and drop trimmed constraint."""
    # 1. Drop trimmed check constraint
    op.execute(
        sa.text(
            "ALTER TABLE core.asset_categories "
            "DROP CONSTRAINT IF EXISTS ck_asset_categories_name_trimmed"
        )
    )

    # 2. Drop lower(btrim(name)) unique index
    op.drop_index(
        "uq_asset_categories_org_name_lower",
        table_name="asset_categories",
        schema="core",
    )

    # 3. Restore original lower(name) unique index
    op.create_index(
        "uq_asset_categories_org_name_lower",
        "asset_categories",
        ["organization_id", sa.text("lower(name)")],
        unique=True,
        schema="core",
    )
