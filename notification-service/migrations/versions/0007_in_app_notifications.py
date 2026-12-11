"""0007_in_app_notifications

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-11 14:25:00.000000

Add notifications.in_app_notifications table for per-user in-app notifications.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "in_app_notifications",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("inbox_event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("recipient_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column("category", sa.String(length=40), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("entity_type", sa.String(length=60), nullable=True),
        sa.Column("entity_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("action_url", sa.String(length=255), nullable=True),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_name", sa.String(length=160), nullable=True),
        sa.Column(
            "metadata_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "is_read",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "category IN ('WORK_ORDER', 'PM_ASSIGNMENT', 'INVENTORY', 'SYSTEM')",
            name="ck_in_app_notifications_category",
        ),
        sa.ForeignKeyConstraint(
            ["inbox_event_id"],
            ["notifications.inbox_events.event_id"],
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "inbox_event_id",
            "recipient_user_id",
            name="uq_in_app_notifications_event_recipient",
        ),
        schema="notifications",
    )
    op.create_index(
        "idx_in_app_notifications_recipient_created",
        "in_app_notifications",
        ["recipient_user_id", "created_at"],
        unique=False,
        schema="notifications",
    )
    op.create_index(
        "idx_in_app_notifications_recipient_unread",
        "in_app_notifications",
        ["recipient_user_id", "is_read", "created_at"],
        unique=False,
        schema="notifications",
    )


def downgrade() -> None:
    op.drop_index(
        "idx_in_app_notifications_recipient_unread",
        table_name="in_app_notifications",
        schema="notifications",
    )
    op.drop_index(
        "idx_in_app_notifications_recipient_created",
        table_name="in_app_notifications",
        schema="notifications",
    )
    op.drop_table("in_app_notifications", schema="notifications")
