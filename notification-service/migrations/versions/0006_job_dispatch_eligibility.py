"""0006_job_dispatch_eligibility

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-24 14:00:00.000000

MaintOps Notification Service Foundation (Stage 6D):
- Adds boolean column `dispatch_eligible` to `notifications.notification_jobs`.
  Defaults to false to guarantee all existing jobs remain permanently ineligible.
- Adds partial index `idx_notification_jobs_dispatch_claim`
  on (next_attempt_at, template_code, created_at)
  where dispatch_eligible = true AND status = 'PENDING'.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # 1. Add dispatch_eligible column with default false
    op.add_column(
        "notification_jobs",
        sa.Column(
            "dispatch_eligible",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        schema="notifications",
    )

    # 2. Add partial index for dispatch-eligible pending claims
    op.create_index(
        "idx_notification_jobs_dispatch_claim",
        "notification_jobs",
        ["next_attempt_at", "template_code", "created_at"],
        unique=False,
        schema="notifications",
        postgresql_where=sa.text("dispatch_eligible = true AND status = 'PENDING'"),
    )


def downgrade() -> None:
    # 1. Drop partial index
    op.drop_index(
        "idx_notification_jobs_dispatch_claim",
        table_name="notification_jobs",
        schema="notifications",
    )

    # 2. Drop dispatch_eligible column
    op.drop_column(
        "notification_jobs",
        "dispatch_eligible",
        schema="notifications",
    )
