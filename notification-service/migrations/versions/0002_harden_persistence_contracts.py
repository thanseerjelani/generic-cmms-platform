"""0002_harden_persistence_contracts

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-23 14:30:00.000000

MaintOps Notification Service Foundation (Stage 2C):
- Renames `notifications.inbox_events.id` to `event_id` to eliminate identity ambiguity.
- Adds `notifications.inbox_events.occurred_at` for event occurrence tracking.
- Updates `ck_inbox_events_status` to include 'PROCESSING'.
- Updates `ck_notification_jobs_status` to include 'CANCELLED'.
- Re-binds foreign key constraint `fk_notification_jobs_inbox_event_id_inbox_events` to `event_id`.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # 1. Update check constraints to include intermediate/terminal states
    op.drop_constraint(
        "ck_inbox_events_status",
        "inbox_events",
        schema="notifications",
        type_="check",
    )
    op.create_check_constraint(
        "ck_inbox_events_status",
        "inbox_events",
        "status IN ('RECEIVED', 'PROCESSING', 'PROCESSED', 'IGNORED', 'FAILED', 'DEAD_LETTERED')",
        schema="notifications",
    )

    op.drop_constraint(
        "ck_notification_jobs_status",
        "notification_jobs",
        schema="notifications",
        type_="check",
    )
    op.create_check_constraint(
        "ck_notification_jobs_status",
        "notification_jobs",
        "status IN ('PENDING', 'DISPATCHING', 'SENT', 'FAILED', 'DEAD_LETTERED', 'CANCELLED')",
        schema="notifications",
    )

    # 2. Add occurred_at timestamp column to inbox_events
    op.add_column(
        "inbox_events",
        sa.Column(
            "occurred_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        schema="notifications",
    )

    # 3. Rename PK column id to event_id cleanly
    # Safely drop FK on dependent table, rename PK, recreate FK
    op.drop_constraint(
        "fk_notification_jobs_inbox_event_id_inbox_events",
        "notification_jobs",
        schema="notifications",
        type_="foreignkey",
    )
    op.alter_column(
        "inbox_events",
        "id",
        new_column_name="event_id",
        schema="notifications",
    )
    op.create_foreign_key(
        "fk_notification_jobs_inbox_event_id_inbox_events",
        "notification_jobs",
        "inbox_events",
        ["inbox_event_id"],
        ["event_id"],
        source_schema="notifications",
        referent_schema="notifications",
        ondelete="RESTRICT",
    )


def downgrade() -> None:
    # 1. Revert FK and rename event_id back to id
    op.drop_constraint(
        "fk_notification_jobs_inbox_event_id_inbox_events",
        "notification_jobs",
        schema="notifications",
        type_="foreignkey",
    )
    op.alter_column(
        "inbox_events",
        "event_id",
        new_column_name="id",
        schema="notifications",
    )
    op.create_foreign_key(
        "fk_notification_jobs_inbox_event_id_inbox_events",
        "notification_jobs",
        "inbox_events",
        ["inbox_event_id"],
        ["id"],
        source_schema="notifications",
        referent_schema="notifications",
        ondelete="RESTRICT",
    )

    # 2. Drop occurred_at column
    op.drop_column("inbox_events", "occurred_at", schema="notifications")

    # 3. Revert check constraints
    op.drop_constraint(
        "ck_notification_jobs_status",
        "notification_jobs",
        schema="notifications",
        type_="check",
    )
    op.create_check_constraint(
        "ck_notification_jobs_status",
        "notification_jobs",
        "status IN ('PENDING', 'DISPATCHING', 'SENT', 'FAILED', 'DEAD_LETTERED')",
        schema="notifications",
    )

    op.drop_constraint(
        "ck_inbox_events_status",
        "inbox_events",
        schema="notifications",
        type_="check",
    )
    op.create_check_constraint(
        "ck_inbox_events_status",
        "inbox_events",
        "status IN ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED', 'DEAD_LETTERED')",
        schema="notifications",
    )
