"""stock_request_returns

Revision ID: 0045
Revises: 0044
Create Date: 2026-12-14 11:50:00.000000

Adds returned quantity tracking so accepted tool requests can be returned
and stock restored.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0045"
down_revision: str | Sequence[str] | None = "0044"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add return tracking columns and allow RETURNED status."""
    op.add_column(
        "stock_requests",
        sa.Column(
            "returned_quantity",
            sa.Numeric(14, 3),
            nullable=False,
            server_default=sa.text("0"),
        ),
        schema="inventory",
    )
    op.drop_constraint(
        "ck_stock_requests_status",
        "stock_requests",
        schema="inventory",
        type_="check",
    )
    op.create_check_constraint(
        "ck_stock_requests_status",
        "stock_requests",
        "status IN ('PENDING', 'APPROVED', 'REJECTED', 'RETURNED')",
        schema="inventory",
    )
    op.create_check_constraint(
        "ck_stock_requests_returned_non_negative",
        "stock_requests",
        "returned_quantity >= 0",
        schema="inventory",
    )


def downgrade() -> None:
    """Remove return tracking and restore the previous status constraint."""
    op.drop_constraint(
        "ck_stock_requests_returned_non_negative",
        "stock_requests",
        schema="inventory",
        type_="check",
    )
    op.drop_constraint(
        "ck_stock_requests_status",
        "stock_requests",
        schema="inventory",
        type_="check",
    )
    op.create_check_constraint(
        "ck_stock_requests_status",
        "stock_requests",
        "status IN ('PENDING', 'APPROVED', 'REJECTED')",
        schema="inventory",
    )
    op.drop_column("stock_requests", "returned_quantity", schema="inventory")
