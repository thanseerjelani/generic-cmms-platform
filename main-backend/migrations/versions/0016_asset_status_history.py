"""asset_status_history

Revision ID: 0016
Revises: 0015
Create Date: 2026-11-28 12:00:00.000000

Stage AM-3: Asset Status History table for recording state transitions,
reasons, actors, and timestamps.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers, used by Alembic.
revision: str = "0016"
down_revision: str | Sequence[str] | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create core.asset_status_history table and associated indexes/constraints."""
    op.create_table(
        "asset_status_history",
        sa.Column(
            "id",
            UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "organization_id",
            UUID(as_uuid=True),
            sa.ForeignKey("core.organizations.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "asset_id",
            UUID(as_uuid=True),
            sa.ForeignKey("core.assets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("previous_status", sa.String(30), nullable=False),
        sa.Column("new_status", sa.String(30), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column(
            "changed_by_user_id",
            UUID(as_uuid=True),
            sa.ForeignKey("core.users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "changed_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "previous_status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED') "
            "AND new_status IN ('ACTIVE', 'INACTIVE', 'UNDER_MAINTENANCE', 'DECOMMISSIONED')",
            name="status_history_statuses",
        ),
        sa.CheckConstraint(
            "previous_status <> new_status",
            name="status_history_transition_distinct",
        ),
        schema="core",
    )

    op.create_index(
        "ix_asset_status_history_asset_id_changed_at",
        "asset_status_history",
        ["asset_id", sa.text("changed_at DESC")],
        schema="core",
    )
    op.create_index(
        "ix_asset_status_history_organization_id",
        "asset_status_history",
        ["organization_id"],
        schema="core",
    )
    op.create_index(
        "ix_asset_status_history_changed_by_user_id",
        "asset_status_history",
        ["changed_by_user_id"],
        schema="core",
    )


def downgrade() -> None:
    """Drop core.asset_status_history table and its indexes."""
    op.drop_table("asset_status_history", schema="core")
