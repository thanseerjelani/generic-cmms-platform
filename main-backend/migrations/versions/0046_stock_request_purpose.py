"""stock_request_purpose

Revision ID: 0046
Revises: 0045
Create Date: 2026-12-14 12:00:00.000000

Stores the technician purpose of use on inventory requests.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0046"
down_revision: str | Sequence[str] | None = "0045"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add optional purpose of use to stock requests."""
    op.add_column(
        "stock_requests",
        sa.Column("purpose_of_use", sa.Text(), nullable=True),
        schema="inventory",
    )


def downgrade() -> None:
    """Remove purpose of use from stock requests."""
    op.drop_column("stock_requests", "purpose_of_use", schema="inventory")
