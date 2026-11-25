"""0005_notification_delivery_and_leasing

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-24 10:00:00.000000

MaintOps Notification Service Foundation (Stage 5B):
- Adds leasing columns `locked_at` and `locked_by` to `notifications.notification_jobs`.
- Adds partial index `idx_notification_jobs_claim` on (status, next_attempt_at, template_code)
  where status = 'PENDING' for high-throughput atomic job leasing.
- Creates `notifications.notification_delivery_attempts` table to record every delivery execution.
- Enforces strict check constraints and uniqueness on (job_id, attempt_number).
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID as PG_UUID

# revision identifiers, used by Alembic.
revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # 1. Add leasing columns to notification_jobs
    op.add_column(
        "notification_jobs",
        sa.Column("locked_at", sa.DateTime(timezone=True), nullable=True),
        schema="notifications",
    )
    op.add_column(
        "notification_jobs",
        sa.Column("locked_by", sa.String(length=100), nullable=True),
        schema="notifications",
    )

    # 2. Add partial claim index for worker leasing
    op.create_index(
        "idx_notification_jobs_claim",
        "notification_jobs",
        ["status", "next_attempt_at", "template_code"],
        schema="notifications",
        postgresql_where=sa.text("status = 'PENDING'"),
    )

    # 3. Create notification_delivery_attempts table
    op.create_table(
        "notification_delivery_attempts",
        sa.Column(
            "id",
            PG_UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "job_id",
            PG_UUID(as_uuid=True),
            sa.ForeignKey("notifications.notification_jobs.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("attempt_number", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("response_code", sa.Integer(), nullable=True),
        sa.Column("error_code", sa.String(length=50), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "status IN ("
            "'STARTED', 'SUCCESS', 'TRANSIENT_FAILURE', 'PERMANENT_FAILURE', 'UNKNOWN_OUTCOME'"
            ")",
            name="ck_delivery_attempts_status",
        ),
        sa.CheckConstraint(
            "attempt_number >= 1",
            name="ck_delivery_attempts_attempt_num",
        ),
        sa.CheckConstraint(
            "duration_ms IS NULL OR duration_ms >= 0",
            name="ck_delivery_attempts_duration",
        ),
        sa.UniqueConstraint(
            "job_id",
            "attempt_number",
            name="uq_delivery_attempts_job_attempt",
        ),
        schema="notifications",
    )

    # 4. Create indexes on delivery attempts
    op.create_index(
        "idx_delivery_attempts_job_attempt",
        "notification_delivery_attempts",
        ["job_id", "attempt_number"],
        schema="notifications",
    )
    op.create_index(
        "idx_delivery_attempts_started",
        "notification_delivery_attempts",
        ["started_at"],
        schema="notifications",
    )


def downgrade() -> None:
    # 1. Drop indexes and delivery attempts table
    op.drop_index(
        "idx_delivery_attempts_started",
        table_name="notification_delivery_attempts",
        schema="notifications",
    )
    op.drop_index(
        "idx_delivery_attempts_job_attempt",
        table_name="notification_delivery_attempts",
        schema="notifications",
    )
    op.drop_table("notification_delivery_attempts", schema="notifications")

    # 2. Drop partial claim index
    op.drop_index(
        "idx_notification_jobs_claim",
        table_name="notification_jobs",
        schema="notifications",
    )

    # 3. Drop leasing columns
    op.drop_column("notification_jobs", "locked_by", schema="notifications")
    op.drop_column("notification_jobs", "locked_at", schema="notifications")
