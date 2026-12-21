"""stock_request_collect

Revision ID: 0052
Revises: 0051
Create Date: 2026-12-14 17:25:00.000000

Tracks technician returns separately from admin collection so stock is
restored only after an admin collects the returned tools.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0052"
down_revision: str | Sequence[str] | None = "0051"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add return submission and admin collection tracking."""
    op.add_column(
        "stock_requests",
        sa.Column(
            "collected_quantity",
            sa.Numeric(14, 3),
            nullable=False,
            server_default=sa.text("0"),
        ),
        schema="inventory",
    )
    op.add_column(
        "stock_requests",
        sa.Column("return_note", sa.Text(), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "stock_requests",
        sa.Column("returned_by_user_id", sa.Uuid(), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "stock_requests",
        sa.Column("returned_at", sa.DateTime(timezone=True), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "stock_requests",
        sa.Column("collected_by_user_id", sa.Uuid(), nullable=True),
        schema="inventory",
    )
    op.add_column(
        "stock_requests",
        sa.Column("collected_at", sa.DateTime(timezone=True), nullable=True),
        schema="inventory",
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "ADD CONSTRAINT fk_stock_requests_returned_by_user_id "
            "FOREIGN KEY (returned_by_user_id) REFERENCES core.users(id) ON DELETE SET NULL"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "ADD CONSTRAINT fk_stock_requests_collected_by_user_id "
            "FOREIGN KEY (collected_by_user_id) REFERENCES core.users(id) ON DELETE SET NULL"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "ADD CONSTRAINT ck_stock_requests_collected_non_negative "
            "CHECK (collected_quantity >= 0)"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "ADD CONSTRAINT ck_stock_requests_collected_not_above_returned "
            "CHECK (collected_quantity <= returned_quantity)"
        )
    )
    # Earlier returns restored stock immediately, so those quantities are already collected.
    op.execute(
        sa.text(
            "UPDATE inventory.stock_requests "
            "SET collected_quantity = returned_quantity "
            "WHERE returned_quantity > 0"
        )
    )


def downgrade() -> None:
    """Remove admin collection tracking."""
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "DROP CONSTRAINT IF EXISTS ck_stock_requests_collected_not_above_returned"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "DROP CONSTRAINT IF EXISTS ck_stock_requests_collected_non_negative"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "DROP CONSTRAINT IF EXISTS fk_stock_requests_collected_by_user_id"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE inventory.stock_requests "
            "DROP CONSTRAINT IF EXISTS fk_stock_requests_returned_by_user_id"
        )
    )
    op.drop_column("stock_requests", "collected_at", schema="inventory")
    op.drop_column("stock_requests", "collected_by_user_id", schema="inventory")
    op.drop_column("stock_requests", "returned_at", schema="inventory")
    op.drop_column("stock_requests", "returned_by_user_id", schema="inventory")
    op.drop_column("stock_requests", "return_note", schema="inventory")
    op.drop_column("stock_requests", "collected_quantity", schema="inventory")
