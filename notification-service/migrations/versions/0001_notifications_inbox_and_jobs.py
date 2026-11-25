"""0001_notifications_inbox_and_jobs

Revision ID: 0001
Revises:
Create Date: 2026-11-23 14:00:00.000000

MaintOps Notification Service Foundation (Stage 2):
- Creates `notifications.inbox_events` table for durable event deduplication and traceability.
- Creates `notifications.notification_jobs` table for persistent notification delivery items.
- Enforces strict constraints, positive attempts, and delivery uniqueness.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0001"
down_revision: str | None = None
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # 1. Create inbox_events
    op.create_table(
        "inbox_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column("event_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("producer", sa.String(length=100), nullable=False),
        sa.Column("aggregate_type", sa.String(length=100), nullable=False),
        sa.Column("aggregate_id", sa.String(length=100), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column("payload_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="RECEIVED"),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error_code", sa.String(length=50), nullable=True),
        sa.CheckConstraint(
            "status IN ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED', 'DEAD_LETTERED')",
            name="ck_inbox_events_status",
        ),
        schema="notifications",
    )

    op.create_index(
        "idx_inbox_events_received",
        "inbox_events",
        ["received_at"],
        schema="notifications",
    )
    op.create_index(
        "idx_inbox_events_correlation",
        "inbox_events",
        ["correlation_id"],
        schema="notifications",
    )
    op.create_index(
        "idx_inbox_events_type_received",
        "inbox_events",
        ["event_type", "received_at"],
        schema="notifications",
    )

    # 2. Create notification_jobs
    op.create_table(
        "notification_jobs",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("inbox_event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("recipient_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("recipient_destination", sa.String(length=255), nullable=False),
        sa.Column("channel", sa.String(length=50), nullable=False, server_default="EMAIL"),
        sa.Column("template_code", sa.String(length=100), nullable=False),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="PENDING"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="5"),
        sa.Column(
            "next_attempt_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error_code", sa.String(length=50), nullable=True),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "status IN ('PENDING', 'DISPATCHING', 'SENT', 'FAILED', 'DEAD_LETTERED')",
            name="ck_notification_jobs_status",
        ),
        sa.CheckConstraint(
            "attempts >= 0",
            name="ck_notification_jobs_attempts_non_negative",
        ),
        sa.CheckConstraint(
            "max_attempts >= 1",
            name="ck_notification_jobs_max_attempts_positive",
        ),
        sa.ForeignKeyConstraint(
            ["inbox_event_id"],
            ["notifications.inbox_events.id"],
            name="fk_notification_jobs_inbox_event_id_inbox_events",
            ondelete="RESTRICT",
        ),
        sa.UniqueConstraint(
            "inbox_event_id",
            "channel",
            "template_code",
            "recipient_destination",
            name="uq_notification_jobs_event_channel_tmpl_dest",
        ),
        schema="notifications",
    )

    op.create_index(
        "idx_notification_jobs_pending",
        "notification_jobs",
        ["next_attempt_at", "created_at"],
        schema="notifications",
        postgresql_where=sa.text("status = 'PENDING'"),
    )
    op.create_index(
        "idx_notification_jobs_recipient",
        "notification_jobs",
        ["recipient_user_id"],
        schema="notifications",
    )
    op.create_index(
        "idx_notification_jobs_correlation",
        "notification_jobs",
        ["correlation_id"],
        schema="notifications",
    )


def downgrade() -> None:
    op.drop_table("notification_jobs", schema="notifications")
    op.drop_table("inbox_events", schema="notifications")
