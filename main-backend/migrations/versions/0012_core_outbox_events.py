"""core_outbox_events

Revision ID: 0012
Revises: 0011
Create Date: 2026-11-20 15:30:00.000000

MaintOps Transactional Outbox Foundation (Phase 3):
- Creates `core.outbox_events` table for reliable transactional event publishing.
- Supports atomic outbox writes with business data.
- Includes partial indexes for pending event polling and lease recovery.
- Check constraint on outbox status lifecycle.
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "outbox_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column("event_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("aggregate_type", sa.String(length=100), nullable=False),
        sa.Column("aggregate_id", sa.String(length=100), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="PENDING"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "available_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("locked_by", sa.String(length=100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "status IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED')",
            name="ck_outbox_events_status",
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["core.organizations.id"],
            name="fk_outbox_events_organization_id_organizations",
            ondelete="SET NULL",
        ),
        schema="core",
    )

    # Partial index for fast claiming of pending events
    op.create_index(
        "idx_outbox_events_pending",
        "outbox_events",
        ["available_at", "created_at"],
        schema="core",
        postgresql_where=sa.text("status = 'PENDING'"),
    )

    # Partial index for lease recovery
    op.create_index(
        "idx_outbox_events_processing",
        "outbox_events",
        ["locked_at"],
        schema="core",
        postgresql_where=sa.text("status = 'PROCESSING'"),
    )

    # Index for workflow tracing
    op.create_index(
        "idx_outbox_events_correlation",
        "outbox_events",
        ["correlation_id"],
        schema="core",
    )

    # Index for aggregate event history
    op.create_index(
        "idx_outbox_events_aggregate",
        "outbox_events",
        ["aggregate_type", "aggregate_id"],
        schema="core",
    )


def downgrade() -> None:
    op.drop_index("idx_outbox_events_aggregate", table_name="outbox_events", schema="core")
    op.drop_index("idx_outbox_events_correlation", table_name="outbox_events", schema="core")
    op.drop_index("idx_outbox_events_processing", table_name="outbox_events", schema="core")
    op.drop_index("idx_outbox_events_pending", table_name="outbox_events", schema="core")
    op.drop_table("outbox_events", schema="core")
