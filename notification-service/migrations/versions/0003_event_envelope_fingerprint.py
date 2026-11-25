"""0003_event_envelope_fingerprint

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-23 15:15:00.000000

MaintOps Notification Service Foundation (Stage 3):
- Renames `notifications.inbox_events.payload_fingerprint` to `event_fingerprint`
  to reflect full-envelope canonical fingerprinting covering event identity,
  version, producer, aggregate, timestamps, and payload.
"""

from __future__ import annotations

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.alter_column(
        "inbox_events",
        "payload_fingerprint",
        new_column_name="event_fingerprint",
        schema="notifications",
    )


def downgrade() -> None:
    op.alter_column(
        "inbox_events",
        "event_fingerprint",
        new_column_name="payload_fingerprint",
        schema="notifications",
    )
