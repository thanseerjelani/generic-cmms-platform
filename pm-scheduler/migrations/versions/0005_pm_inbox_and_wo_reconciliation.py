"""pm_inbox_and_wo_reconciliation

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-09 12:55:00.000000

Phase 4 PM Scheduler Migration (Inbox Ledger, Work Order Reconciliation & Reissue Linkage):
- Creates ``pm.inbox_events`` for atomic inbound Core Work Order event deduplication
  and canonical SHA-256 payload fingerprinting.
- Adds additive reconciliation, cancellation, and reissue columns to ``pm.schedule_occurrences``:
  - ``generation_requested_at``
  - ``last_reconciled_at``
  - ``cancelled_at``
  - ``cancellation_reason``
  - ``reissued_from_occurrence_id`` (self-FK ``ON DELETE RESTRICT`` + unique partial index
    preventing duplicate reissue of the same cancelled occurrence)
  - Updates ``trigger_reason`` check constraint to include ``'REISSUED'``.
- Updates ``pm.outbox_events`` to support explicit ``SUPERSEDED`` lifecycle transition for
  legacy Phase 3 ``pm.occurrence.created.v1`` rows superseded by
  ``pm.work_order.create.requested.v1`` (OD-4.3), adding ``superseded_by_event_id`` and
  ``superseded_reason``.
- Updates ``pm.schedule_skipped_cycles`` reason check constraint to include ``'PLANNER_SKIPPED'``.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0005"
down_revision: str | Sequence[str] | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create pm.inbox_events and apply additive Phase 4 occurrence/outbox updates."""
    # 1. pm.inbox_events
    op.create_table(
        "inbox_events",
        sa.Column("event_id", sa.Uuid(), primary_key=True),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column(
            "event_version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("producer", sa.String(length=64), nullable=False),
        sa.Column("aggregate_type", sa.String(length=100), nullable=False),
        sa.Column("aggregate_id", sa.String(length=100), nullable=False),
        sa.Column("payload_sha256", sa.String(length=64), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=True),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PROCESSED'"),
        ),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "status IN ('PROCESSED', 'IGNORED', 'REJECTED', 'FAILED')",
            name="ck_inbox_events_status_valid",
        ),
        sa.CheckConstraint(
            "event_version >= 1",
            name="ck_inbox_events_version_positive",
        ),
        schema="pm",
    )
    op.create_index(
        "ix_pm_inbox_events_type_received",
        "inbox_events",
        ["event_type", "received_at"],
        schema="pm",
    )
    op.create_index(
        "ix_pm_inbox_events_aggregate",
        "inbox_events",
        ["aggregate_type", "aggregate_id"],
        schema="pm",
    )

    # 2. Additive columns & indexes on pm.schedule_occurrences
    op.add_column(
        "schedule_occurrences",
        sa.Column("generation_requested_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_occurrences",
        sa.Column("last_reconciled_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_occurrences",
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_occurrences",
        sa.Column("cancellation_reason", sa.Text(), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_occurrences",
        sa.Column(
            "reissued_from_occurrence_id",
            sa.Uuid(),
            sa.ForeignKey("pm.schedule_occurrences.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        schema="pm",
    )
    op.create_index(
        "uq_schedule_occurrences_reissued_from",
        "schedule_occurrences",
        ["reissued_from_occurrence_id"],
        unique=True,
        schema="pm",
        postgresql_where=sa.text("reissued_from_occurrence_id IS NOT NULL"),
    )
    op.create_index(
        "ix_schedule_occurrences_gen_requested",
        "schedule_occurrences",
        ["generation_requested_at"],
        schema="pm",
        postgresql_where=sa.text("status = 'GENERATION_REQUESTED'"),
    )

    op.drop_constraint(
        "ck_schedule_occurrences_trigger_reason_valid",
        "schedule_occurrences",
        schema="pm",
        type_="check",
    )
    op.create_check_constraint(
        "ck_schedule_occurrences_trigger_reason_valid",
        "schedule_occurrences",
        "trigger_reason IN ('SCHEDULED', 'IMMEDIATE_ACTIVATION', 'CATCH_UP_RESUME', 'REISSUED')",
        schema="pm",
    )

    # 3. Additive supersession columns & status check on pm.outbox_events
    op.add_column(
        "outbox_events",
        sa.Column(
            "superseded_by_event_id",
            sa.Uuid(),
            sa.ForeignKey("pm.outbox_events.id", ondelete="SET NULL"),
            nullable=True,
        ),
        schema="pm",
    )
    op.add_column(
        "outbox_events",
        sa.Column("superseded_reason", sa.Text(), nullable=True),
        schema="pm",
    )
    op.drop_constraint(
        "ck_pm_outbox_events_status_valid",
        "outbox_events",
        schema="pm",
        type_="check",
    )
    op.create_check_constraint(
        "ck_pm_outbox_events_status_valid",
        "outbox_events",
        "status IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED', 'SUPERSEDED')",
        schema="pm",
    )

    # 4. Update pm.schedule_skipped_cycles reason check constraint
    op.drop_constraint(
        "ck_schedule_skipped_cycles_reason_valid",
        "schedule_skipped_cycles",
        schema="pm",
        type_="check",
    )
    op.create_check_constraint(
        "ck_schedule_skipped_cycles_reason_valid",
        "schedule_skipped_cycles",
        "reason IN ('SCHEDULE_PAUSED', 'WORKER_DOWNTIME', 'OPEN_OCCURRENCE_ACTIVE', "
        "'PLANNER_SKIPPED')",
        schema="pm",
    )


def downgrade() -> None:
    """Revert Phase 4 PM Scheduler schema additions cleanly."""
    op.drop_constraint(
        "ck_schedule_skipped_cycles_reason_valid",
        "schedule_skipped_cycles",
        schema="pm",
        type_="check",
    )
    op.create_check_constraint(
        "ck_schedule_skipped_cycles_reason_valid",
        "schedule_skipped_cycles",
        "reason IN ('SCHEDULE_PAUSED', 'WORKER_DOWNTIME', 'OPEN_OCCURRENCE_ACTIVE')",
        schema="pm",
    )

    op.drop_constraint(
        "ck_pm_outbox_events_status_valid",
        "outbox_events",
        schema="pm",
        type_="check",
    )
    op.create_check_constraint(
        "ck_pm_outbox_events_status_valid",
        "outbox_events",
        "status IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED')",
        schema="pm",
    )
    op.drop_column("outbox_events", "superseded_reason", schema="pm")
    op.drop_column("outbox_events", "superseded_by_event_id", schema="pm")

    op.drop_constraint(
        "ck_schedule_occurrences_trigger_reason_valid",
        "schedule_occurrences",
        schema="pm",
        type_="check",
    )
    op.create_check_constraint(
        "ck_schedule_occurrences_trigger_reason_valid",
        "schedule_occurrences",
        "trigger_reason IN ('SCHEDULED', 'IMMEDIATE_ACTIVATION', 'CATCH_UP_RESUME')",
        schema="pm",
    )
    op.drop_index(
        "ix_schedule_occurrences_gen_requested",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_index(
        "uq_schedule_occurrences_reissued_from",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_column("schedule_occurrences", "reissued_from_occurrence_id", schema="pm")
    op.drop_column("schedule_occurrences", "cancellation_reason", schema="pm")
    op.drop_column("schedule_occurrences", "cancelled_at", schema="pm")
    op.drop_column("schedule_occurrences", "last_reconciled_at", schema="pm")
    op.drop_column("schedule_occurrences", "generation_requested_at", schema="pm")

    op.drop_index("ix_pm_inbox_events_aggregate", table_name="inbox_events", schema="pm")
    op.drop_index("ix_pm_inbox_events_type_received", table_name="inbox_events", schema="pm")
    op.drop_table("inbox_events", schema="pm")
