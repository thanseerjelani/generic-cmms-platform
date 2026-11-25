"""0004_event_fingerprint_version

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-23 15:35:00.000000

MaintOps Notification Service Foundation (Stage 4B):
- Adds `fingerprint_version SMALLINT NOT NULL DEFAULT 2` to `notifications.inbox_events`.
- Backfills any pre-existing rows to fingerprint_version 1 (legacy payload-only hash).
- Enforces fingerprint_version 2 for all full-envelope canonical fingerprints.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # 1. Add fingerprint_version column with default 2
    op.add_column(
        "inbox_events",
        sa.Column(
            "fingerprint_version",
            sa.SmallInteger(),
            nullable=False,
            server_default="2",
        ),
        schema="notifications",
    )

    # 2. Mark any pre-existing rows as version 1 (legacy payload-only fingerprints)
    op.execute(
        "UPDATE notifications.inbox_events "
        "SET fingerprint_version = 1 WHERE received_at IS NOT NULL;"
    )


def downgrade() -> None:
    op.drop_column("inbox_events", "fingerprint_version", schema="notifications")
