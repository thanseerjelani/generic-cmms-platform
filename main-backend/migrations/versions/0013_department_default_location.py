"""department_default_location

Revision ID: 0013
Revises: 0012
Create Date: 2026-11-25 15:20:00.000000

Adds optional default location + address on organizational departments:
- core.departments.default_location_id (FK -> core.locations.id, ON DELETE SET NULL)
- core.departments.address (nullable text)
- Index ix_departments_default_location_id for lookup performance

Rebased from concurrent 0012 onto 0012_core_outbox_events (Second Merge Rebases rule).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add optional default_location_id and address columns to departments."""
    op.add_column(
        "departments",
        sa.Column("default_location_id", sa.Uuid(), nullable=True),
        schema="core",
    )
    op.add_column(
        "departments",
        sa.Column("address", sa.Text(), nullable=True),
        schema="core",
    )
    op.create_foreign_key(
        "fk_departments_default_location_id",
        "departments",
        "locations",
        ["default_location_id"],
        ["id"],
        source_schema="core",
        referent_schema="core",
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_departments_default_location_id",
        "departments",
        ["default_location_id"],
        schema="core",
    )


def downgrade() -> None:
    """Remove department default location columns."""
    op.drop_index(
        "ix_departments_default_location_id",
        table_name="departments",
        schema="core",
    )
    op.drop_constraint(
        "fk_departments_default_location_id",
        "departments",
        schema="core",
        type_="foreignkey",
    )
    op.drop_column("departments", "address", schema="core")
    op.drop_column("departments", "default_location_id", schema="core")
