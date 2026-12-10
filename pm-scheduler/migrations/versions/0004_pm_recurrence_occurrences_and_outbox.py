"""pm_recurrence_occurrences_and_outbox

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-09 11:05:00.000000

Phase 3 PM Scheduler Migration (Durable Time Based Evaluator & PM Occurrences):
- Adds ``first_due_mode`` (default ``INTERVAL_AFTER_EFFECTIVE``) and resume metadata
  to ``pm.assignment_batches`` and ``pm.pm_schedules``.
- Adds ``location_id_snapshot``, evaluator due-tracking fields, ``missed_cycles_total``,
  and ``config_version`` to ``pm.pm_schedules``.
- Adds ``first_due_at``, ``last_completed_at``, ``next_due_at``, and missed-cycle
  counters to ``pm.schedule_checkpoint_rules``.
- Backfills ``first_due_at``, ``next_due_at``, and ``next_evaluation_due_at`` for any
  pre-existing ``ACTIVE`` Phase 2/2.1 schedules using local-midnight calendar arithmetic
  in each schedule's persisted IANA timezone snapshot (without creating occurrences or
  outbox events, and leaving DRAFT/ARCHIVED/REJECTED schedules untouched).
- Creates sequence ``pm.occurrence_code_seq`` (for ``PMO-000001`` display codes).
- Creates PM-owned tables:
  1. ``pm.schedule_occurrences``
  2. ``pm.occurrence_checkpoint_rules`` (with partial unique index
     ``uq_occ_cp_rules_single_open_per_rule`` enforcing D9 rule #1)
  3. ``pm.schedule_skipped_cycles``
  4. ``pm.outbox_events`` (transactional outbox staging for ``pm.occurrence.created.v1``)
- Zero cross-schema foreign keys to ``core.*``, ``inventory.*``, or ``notifications.*``.
"""

from __future__ import annotations

import calendar
from collections.abc import Sequence
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _resolve_local_wall_to_utc(naive_local: datetime, tz: ZoneInfo) -> datetime:
    """Resolve naive local wall time to UTC using DG-3 DST rules (pure stdlib helper)."""
    candidate = naive_local.replace(tzinfo=tz, fold=0)
    round_trip = candidate.astimezone(timezone.utc).astimezone(tz)
    if (
        round_trip.year == naive_local.year
        and round_trip.month == naive_local.month
        and round_trip.day == naive_local.day
        and round_trip.hour == naive_local.hour
        and round_trip.minute == naive_local.minute
        and round_trip.second == naive_local.second
    ):
        return candidate.astimezone(timezone.utc)
    # Spring-forward nonexistent local wall time -> shift forward by exact DST gap.
    before_offset = (naive_local - timedelta(hours=3)).replace(tzinfo=tz, fold=0).utcoffset()
    after_offset = (naive_local + timedelta(hours=3)).replace(tzinfo=tz, fold=1).utcoffset()
    gap = (
        (after_offset - before_offset)
        if (before_offset is not None and after_offset is not None and after_offset > before_offset)
        else timedelta(hours=1)
    )
    shifted = (naive_local + gap).replace(tzinfo=tz, fold=0)
    return shifted.astimezone(timezone.utc)


def _compute_backfill_first_due_utc(
    effective_start_date: date,
    interval_value: int,
    interval_unit: str,
    tz_name: str,
) -> datetime:
    """Compute INTERVAL_AFTER_EFFECTIVE first_due_at for legacy active schedules."""
    try:
        tz = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        tz = ZoneInfo("UTC")

    anchor_local = datetime.combine(effective_start_date, time(0, 0, 0))
    if interval_unit == "DAY":
        target_local = anchor_local + timedelta(days=interval_value)
    elif interval_unit == "WEEK":
        target_local = anchor_local + timedelta(days=7 * interval_value)
    elif interval_unit == "MONTH":
        total_months = (anchor_local.year * 12 + (anchor_local.month - 1)) + interval_value
        target_year, zero_month = divmod(total_months, 12)
        target_month = zero_month + 1
        target_day = min(anchor_local.day, calendar.monthrange(target_year, target_month)[1])
        target_local = anchor_local.replace(year=target_year, month=target_month, day=target_day)
    elif interval_unit == "YEAR":
        target_year = anchor_local.year + interval_value
        target_day = min(anchor_local.day, calendar.monthrange(target_year, anchor_local.month)[1])
        target_local = anchor_local.replace(year=target_year, day=target_day)
    else:
        raise ValueError(f"Unsupported interval_unit '{interval_unit}' during 0004 backfill.")
    return _resolve_local_wall_to_utc(target_local, tz)


def upgrade() -> None:
    """Apply additive Phase 3 recurrence, occurrence, skipped-cycle, and outbox schema."""
    # ── 1. Occurrence code sequence ───────────────────────────────────────────
    op.execute(
        "CREATE SEQUENCE IF NOT EXISTS pm.occurrence_code_seq "
        "START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;"
    )

    # ── 2. Additive columns on pm.assignment_batches ──────────────────────────
    op.add_column(
        "assignment_batches",
        sa.Column(
            "first_due_mode",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'INTERVAL_AFTER_EFFECTIVE'"),
        ),
        schema="pm",
    )
    op.add_column(
        "assignment_batches",
        sa.Column("resumed_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "assignment_batches",
        sa.Column("resumed_by_user_id", sa.Uuid(), nullable=True),
        schema="pm",
    )
    op.create_check_constraint(
        "ck_assignment_batches_first_due_mode_valid",
        "assignment_batches",
        "first_due_mode IN ('INTERVAL_AFTER_EFFECTIVE', 'IMMEDIATE')",
        schema="pm",
    )

    # ── 3. Additive columns & indexes on pm.pm_schedules ──────────────────────
    op.add_column(
        "pm_schedules",
        sa.Column(
            "first_due_mode",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'INTERVAL_AFTER_EFFECTIVE'"),
        ),
        schema="pm",
    )
    op.add_column(
        "pm_schedules",
        sa.Column("location_id_snapshot", sa.Uuid(), nullable=True),
        schema="pm",
    )
    op.add_column(
        "pm_schedules",
        sa.Column("resumed_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "pm_schedules",
        sa.Column("last_evaluated_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "pm_schedules",
        sa.Column("next_evaluation_due_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "pm_schedules",
        sa.Column(
            "missed_cycles_total",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        schema="pm",
    )
    op.add_column(
        "pm_schedules",
        sa.Column(
            "config_version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        schema="pm",
    )
    op.create_check_constraint(
        "ck_pm_schedules_first_due_mode_valid",
        "pm_schedules",
        "first_due_mode IN ('INTERVAL_AFTER_EFFECTIVE', 'IMMEDIATE')",
        schema="pm",
    )
    op.create_check_constraint(
        "ck_pm_schedules_missed_cycles_non_negative",
        "pm_schedules",
        "missed_cycles_total >= 0",
        schema="pm",
    )
    op.create_check_constraint(
        "ck_pm_schedules_config_version_positive",
        "pm_schedules",
        "config_version >= 1",
        schema="pm",
    )
    op.create_index(
        "ix_pm_schedules_eval_due",
        "pm_schedules",
        ["next_evaluation_due_at", "id"],
        schema="pm",
        postgresql_where=sa.text("status = 'ACTIVE' AND next_evaluation_due_at IS NOT NULL"),
    )
    op.create_index(
        "ix_pm_schedules_org_location",
        "pm_schedules",
        ["organization_id", "location_id_snapshot"],
        schema="pm",
    )

    # ── 4. Additive columns & index on pm.schedule_checkpoint_rules ───────────
    op.add_column(
        "schedule_checkpoint_rules",
        sa.Column("first_due_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_checkpoint_rules",
        sa.Column("last_completed_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_checkpoint_rules",
        sa.Column("next_due_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_checkpoint_rules",
        sa.Column(
            "missed_cycles_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        schema="pm",
    )
    op.add_column(
        "schedule_checkpoint_rules",
        sa.Column("last_missed_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.add_column(
        "schedule_checkpoint_rules",
        sa.Column("last_catchup_at", sa.DateTime(timezone=True), nullable=True),
        schema="pm",
    )
    op.create_check_constraint(
        "ck_schedule_cp_rules_missed_cycles_non_negative",
        "schedule_checkpoint_rules",
        "missed_cycles_count >= 0",
        schema="pm",
    )
    op.create_index(
        "ix_schedule_cp_rules_due",
        "schedule_checkpoint_rules",
        ["pm_schedule_id", "next_due_at"],
        schema="pm",
        postgresql_where=sa.text("is_active = TRUE AND next_due_at IS NOT NULL"),
    )

    # ── 5. Backfill recurrence baselines for pre-existing ACTIVE schedules ────
    conn = op.get_bind()
    active_rules = conn.execute(
        sa.text(
            """
            SELECT r.id AS rule_id,
                   r.pm_schedule_id AS schedule_id,
                   r.interval_value,
                   r.interval_unit,
                   s.effective_start_date,
                   s.timezone
            FROM pm.schedule_checkpoint_rules r
            JOIN pm.pm_schedules s ON s.id = r.pm_schedule_id
            WHERE s.status = 'ACTIVE'
              AND r.is_active = TRUE
              AND r.first_due_at IS NULL;
            """
        )
    ).mappings().all()

    min_due_by_schedule: dict[object, datetime] = {}
    rule_update = sa.text(
        """
        UPDATE pm.schedule_checkpoint_rules
        SET first_due_at = :due_at,
            next_due_at = :due_at
        WHERE id = :rule_id;
        """
    )
    for row in active_rules:
        due_utc = _compute_backfill_first_due_utc(
            effective_start_date=row["effective_start_date"],
            interval_value=int(row["interval_value"]),
            interval_unit=str(row["interval_unit"]),
            tz_name=str(row["timezone"]),
        )
        conn.execute(rule_update, {"due_at": due_utc, "rule_id": row["rule_id"]})
        sid = row["schedule_id"]
        if sid not in min_due_by_schedule or due_utc < min_due_by_schedule[sid]:
            min_due_by_schedule[sid] = due_utc

    sched_update = sa.text(
        """
        UPDATE pm.pm_schedules
        SET next_evaluation_due_at = :next_eval
        WHERE id = :schedule_id;
        """
    )
    for sid, min_due in min_due_by_schedule.items():
        conn.execute(sched_update, {"next_eval": min_due, "schedule_id": sid})

    # ── 6. New table: pm.schedule_occurrences ─────────────────────────────────
    op.create_table(
        "schedule_occurrences",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("occurrence_code", sa.String(length=32), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column(
            "assignment_batch_id",
            sa.Uuid(),
            sa.ForeignKey("pm.assignment_batches.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "pm_schedule_id",
            sa.Uuid(),
            sa.ForeignKey("pm.pm_schedules.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("asset_id", sa.Uuid(), nullable=False),
        sa.Column("asset_code_snapshot", sa.String(length=40), nullable=True),
        sa.Column("asset_name_snapshot", sa.String(length=180), nullable=True),
        sa.Column("location_id_snapshot", sa.Uuid(), nullable=True),
        sa.Column("checklist_template_id", sa.Uuid(), nullable=False),
        sa.Column("checklist_template_version_id", sa.Uuid(), nullable=False),
        sa.Column("checklist_template_code_snapshot", sa.String(length=32), nullable=False),
        sa.Column("checklist_template_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("checklist_version_number_snapshot", sa.Integer(), nullable=False),
        sa.Column("assignee_type", sa.String(length=20), nullable=False),
        sa.Column("assignee_user_id", sa.Uuid(), nullable=True),
        sa.Column("assignee_team_id", sa.Uuid(), nullable=True),
        sa.Column("assignee_name_snapshot", sa.String(length=160), nullable=True),
        sa.Column("occurrence_key", sa.String(length=160), nullable=False),
        sa.Column("idempotency_key", sa.String(length=200), nullable=False),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("evaluated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("timezone_snapshot", sa.String(length=64), nullable=False),
        sa.Column(
            "trigger_reason",
            sa.String(length=24),
            nullable=False,
            server_default=sa.text("'SCHEDULED'"),
        ),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'DUE'"),
        ),
        sa.Column(
            "is_open",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column(
            "schedule_config_snapshot",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("work_order_id", sa.Uuid(), nullable=True),
        sa.Column(
            "generation_attempt_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column("last_generation_error", sa.Text(), nullable=True),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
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
            "btrim(occurrence_code) <> ''",
            name="ck_schedule_occurrences_code_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(occurrence_key) <> ''",
            name="ck_schedule_occurrences_key_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(idempotency_key) <> ''",
            name="ck_schedule_occurrences_idempotency_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(timezone_snapshot) <> ''",
            name="ck_schedule_occurrences_tz_not_empty",
        ),
        sa.CheckConstraint(
            "checklist_version_number_snapshot >= 1",
            name="ck_schedule_occurrences_version_positive",
        ),
        sa.CheckConstraint(
            "assignee_type IN ('TECHNICIAN', 'TEAM')",
            name="ck_schedule_occurrences_assignee_type_valid",
        ),
        sa.CheckConstraint(
            "(assignee_type = 'TECHNICIAN' AND assignee_user_id IS NOT NULL "
            "AND assignee_team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND assignee_team_id IS NOT NULL "
            "AND assignee_user_id IS NULL)",
            name="ck_schedule_occurrences_assignee_cardinality",
        ),
        sa.CheckConstraint(
            "trigger_reason IN ('SCHEDULED', 'IMMEDIATE_ACTIVATION', 'CATCH_UP_RESUME')",
            name="ck_schedule_occurrences_trigger_reason_valid",
        ),
        sa.CheckConstraint(
            "status IN ('DUE', 'GENERATION_REQUESTED', 'GENERATED', "
            "'GENERATION_FAILED', 'COMPLETED', 'CANCELLED', 'SKIPPED')",
            name="ck_schedule_occurrences_status_valid",
        ),
        sa.CheckConstraint(
            "is_open = (status IN ('DUE', 'GENERATION_REQUESTED', "
            "'GENERATED', 'GENERATION_FAILED'))",
            name="ck_schedule_occurrences_is_open_consistent",
        ),
        sa.CheckConstraint(
            "generation_attempt_count >= 0",
            name="ck_schedule_occurrences_gen_attempts_non_neg",
        ),
        sa.UniqueConstraint("occurrence_code", name="uq_schedule_occurrences_code"),
        sa.UniqueConstraint("occurrence_key", name="uq_schedule_occurrences_key"),
        sa.UniqueConstraint("idempotency_key", name="uq_schedule_occurrences_idempotency_key"),
        schema="pm",
    )
    op.create_index(
        "ix_schedule_occurrences_org_due",
        "schedule_occurrences",
        ["organization_id", "due_at"],
        schema="pm",
    )
    op.create_index(
        "ix_schedule_occurrences_schedule_due",
        "schedule_occurrences",
        ["pm_schedule_id", "due_at"],
        schema="pm",
    )
    op.create_index(
        "ix_schedule_occurrences_org_status_due",
        "schedule_occurrences",
        ["organization_id", "status", "due_at"],
        schema="pm",
    )
    op.create_index(
        "ix_schedule_occurrences_org_asset_due",
        "schedule_occurrences",
        ["organization_id", "asset_id", "due_at"],
        schema="pm",
    )
    op.create_index(
        "ix_schedule_occurrences_org_batch_due",
        "schedule_occurrences",
        ["organization_id", "assignment_batch_id", "due_at"],
        schema="pm",
    )
    op.create_index(
        "ix_schedule_occurrences_org_location_due",
        "schedule_occurrences",
        ["organization_id", "location_id_snapshot", "due_at"],
        schema="pm",
    )

    # ── 7. New table: pm.occurrence_checkpoint_rules ──────────────────────────
    op.create_table(
        "occurrence_checkpoint_rules",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column(
            "occurrence_id",
            sa.Uuid(),
            sa.ForeignKey("pm.schedule_occurrences.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "pm_schedule_id",
            sa.Uuid(),
            sa.ForeignKey("pm.pm_schedules.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "schedule_checkpoint_rule_id",
            sa.Uuid(),
            sa.ForeignKey("pm.schedule_checkpoint_rules.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("template_group_id", sa.Uuid(), nullable=False),
        sa.Column("template_checkpoint_id", sa.Uuid(), nullable=False),
        sa.Column("checkpoint_code_snapshot", sa.String(length=80), nullable=False),
        sa.Column("group_name_snapshot", sa.String(length=160), nullable=False),
        sa.Column("prompt_snapshot", sa.Text(), nullable=False),
        sa.Column("response_type_snapshot", sa.String(length=20), nullable=False),
        sa.Column("is_required_snapshot", sa.Boolean(), nullable=False),
        sa.Column("instructions_snapshot", sa.Text(), nullable=True),
        sa.Column("unit_snapshot", sa.String(length=40), nullable=True),
        sa.Column("expected_value_snapshot", sa.String(length=120), nullable=True),
        sa.Column("display_order", sa.Integer(), nullable=False),
        sa.Column("frequency_type", sa.String(length=20), nullable=False),
        sa.Column("interval_value", sa.Integer(), nullable=False),
        sa.Column("interval_unit", sa.String(length=16), nullable=False),
        sa.Column(
            "photo_evidence_policy",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'DISABLED'"),
        ),
        sa.Column(
            "video_evidence_policy",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'DISABLED'"),
        ),
        sa.Column(
            "document_evidence_policy",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'DISABLED'"),
        ),
        sa.Column("rule_due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "is_open",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("TRUE"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "btrim(checkpoint_code_snapshot) <> ''",
            name="ck_occ_cp_rules_cp_code_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(group_name_snapshot) <> ''",
            name="ck_occ_cp_rules_group_name_not_empty",
        ),
        sa.CheckConstraint(
            "btrim(prompt_snapshot) <> ''",
            name="ck_occ_cp_rules_prompt_not_empty",
        ),
        sa.CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="ck_occ_cp_rules_response_type_valid",
        ),
        sa.CheckConstraint(
            "display_order >= 1",
            name="ck_occ_cp_rules_display_order_positive",
        ),
        sa.CheckConstraint(
            "frequency_type = 'TIME_BASED'",
            name="ck_occ_cp_rules_frequency_time_based_only",
        ),
        sa.CheckConstraint(
            "interval_value >= 1 AND interval_value <= 9999",
            name="ck_occ_cp_rules_interval_value_range",
        ),
        sa.CheckConstraint(
            "interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')",
            name="ck_occ_cp_rules_interval_unit_valid",
        ),
        sa.CheckConstraint(
            "photo_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="ck_occ_cp_rules_photo_policy_valid",
        ),
        sa.CheckConstraint(
            "video_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="ck_occ_cp_rules_video_policy_valid",
        ),
        sa.CheckConstraint(
            "document_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="ck_occ_cp_rules_document_policy_valid",
        ),
        sa.UniqueConstraint(
            "occurrence_id",
            "schedule_checkpoint_rule_id",
            name="uq_occ_cp_rules_occ_rule",
        ),
        schema="pm",
    )
    op.create_index(
        "uq_occ_cp_rules_single_open_per_rule",
        "occurrence_checkpoint_rules",
        ["pm_schedule_id", "schedule_checkpoint_rule_id"],
        unique=True,
        schema="pm",
        postgresql_where=sa.text("is_open = TRUE"),
    )
    op.create_index(
        "ix_occ_cp_rules_occurrence_order",
        "occurrence_checkpoint_rules",
        ["occurrence_id", "display_order"],
        schema="pm",
    )

    # ── 8. New table: pm.schedule_skipped_cycles ──────────────────────────────
    op.create_table(
        "schedule_skipped_cycles",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column(
            "pm_schedule_id",
            sa.Uuid(),
            sa.ForeignKey("pm.pm_schedules.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "schedule_checkpoint_rule_id",
            sa.Uuid(),
            sa.ForeignKey("pm.schedule_checkpoint_rules.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("missed_due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("detected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "skipped_cycle_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("reason", sa.String(length=32), nullable=False),
        sa.Column(
            "catchup_occurrence_id",
            sa.Uuid(),
            sa.ForeignKey("pm.schedule_occurrences.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "skipped_cycle_count >= 1",
            name="ck_schedule_skipped_cycles_count_positive",
        ),
        sa.CheckConstraint(
            "reason IN ('SCHEDULE_PAUSED', 'WORKER_DOWNTIME', 'OPEN_OCCURRENCE_ACTIVE')",
            name="ck_schedule_skipped_cycles_reason_valid",
        ),
        schema="pm",
    )
    op.create_index(
        "ix_schedule_skipped_cycles_schedule_detected",
        "schedule_skipped_cycles",
        ["pm_schedule_id", "detected_at"],
        schema="pm",
    )
    op.create_index(
        "ix_schedule_skipped_cycles_rule_detected",
        "schedule_skipped_cycles",
        ["schedule_checkpoint_rule_id", "detected_at"],
        schema="pm",
    )

    # ── 9. New table: pm.outbox_events ────────────────────────────────────────
    op.create_table(
        "outbox_events",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("event_type", sa.String(length=100), nullable=False),
        sa.Column(
            "event_version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("aggregate_type", sa.String(length=100), nullable=False),
        sa.Column("aggregate_id", sa.String(length=100), nullable=False),
        sa.Column("organization_id", sa.Uuid(), nullable=False),
        sa.Column("idempotency_key", sa.String(length=200), nullable=True),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("correlation_id", sa.String(length=100), nullable=True),
        sa.Column("causation_id", sa.String(length=100), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PENDING'"),
        ),
        sa.Column(
            "attempts",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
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
            name="ck_pm_outbox_events_status_valid",
        ),
        sa.CheckConstraint(
            "event_version >= 1",
            name="ck_pm_outbox_events_version_positive",
        ),
        sa.CheckConstraint(
            "attempts >= 0",
            name="ck_pm_outbox_events_attempts_non_negative",
        ),
        sa.UniqueConstraint("idempotency_key", name="uq_pm_outbox_events_idempotency_key"),
        schema="pm",
    )
    op.create_index(
        "idx_pm_outbox_events_pending",
        "outbox_events",
        ["available_at", "created_at"],
        schema="pm",
        postgresql_where=sa.text("status = 'PENDING'"),
    )
    op.create_index(
        "idx_pm_outbox_events_processing",
        "outbox_events",
        ["locked_at"],
        schema="pm",
        postgresql_where=sa.text("status = 'PROCESSING'"),
    )
    op.create_index(
        "idx_pm_outbox_events_correlation",
        "outbox_events",
        ["correlation_id"],
        schema="pm",
    )
    op.create_index(
        "idx_pm_outbox_events_aggregate",
        "outbox_events",
        ["aggregate_type", "aggregate_id"],
        schema="pm",
    )


def downgrade() -> None:
    """Remove only Phase 3 tables, sequence, indexes, constraints, and additive columns."""
    op.drop_index("idx_pm_outbox_events_aggregate", table_name="outbox_events", schema="pm")
    op.drop_index("idx_pm_outbox_events_correlation", table_name="outbox_events", schema="pm")
    op.drop_index("idx_pm_outbox_events_processing", table_name="outbox_events", schema="pm")
    op.drop_index("idx_pm_outbox_events_pending", table_name="outbox_events", schema="pm")
    op.drop_table("outbox_events", schema="pm")

    op.drop_index(
        "ix_schedule_skipped_cycles_rule_detected",
        table_name="schedule_skipped_cycles",
        schema="pm",
    )
    op.drop_index(
        "ix_schedule_skipped_cycles_schedule_detected",
        table_name="schedule_skipped_cycles",
        schema="pm",
    )
    op.drop_table("schedule_skipped_cycles", schema="pm")

    op.drop_index(
        "ix_occ_cp_rules_occurrence_order",
        table_name="occurrence_checkpoint_rules",
        schema="pm",
    )
    op.drop_index(
        "uq_occ_cp_rules_single_open_per_rule",
        table_name="occurrence_checkpoint_rules",
        schema="pm",
    )
    op.drop_table("occurrence_checkpoint_rules", schema="pm")

    op.drop_index(
        "ix_schedule_occurrences_org_location_due",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_index(
        "ix_schedule_occurrences_org_batch_due",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_index(
        "ix_schedule_occurrences_org_asset_due",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_index(
        "ix_schedule_occurrences_org_status_due",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_index(
        "ix_schedule_occurrences_schedule_due",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_index(
        "ix_schedule_occurrences_org_due",
        table_name="schedule_occurrences",
        schema="pm",
    )
    op.drop_table("schedule_occurrences", schema="pm")

    op.drop_index("ix_schedule_cp_rules_due", table_name="schedule_checkpoint_rules", schema="pm")
    op.drop_constraint(
        "ck_schedule_cp_rules_missed_cycles_non_negative",
        "schedule_checkpoint_rules",
        schema="pm",
        type_="check",
    )
    op.drop_column("schedule_checkpoint_rules", "last_catchup_at", schema="pm")
    op.drop_column("schedule_checkpoint_rules", "last_missed_at", schema="pm")
    op.drop_column("schedule_checkpoint_rules", "missed_cycles_count", schema="pm")
    op.drop_column("schedule_checkpoint_rules", "next_due_at", schema="pm")
    op.drop_column("schedule_checkpoint_rules", "last_completed_at", schema="pm")
    op.drop_column("schedule_checkpoint_rules", "first_due_at", schema="pm")

    op.drop_index("ix_pm_schedules_org_location", table_name="pm_schedules", schema="pm")
    op.drop_index("ix_pm_schedules_eval_due", table_name="pm_schedules", schema="pm")
    op.drop_constraint(
        "ck_pm_schedules_config_version_positive",
        "pm_schedules",
        schema="pm",
        type_="check",
    )
    op.drop_constraint(
        "ck_pm_schedules_missed_cycles_non_negative",
        "pm_schedules",
        schema="pm",
        type_="check",
    )
    op.drop_constraint(
        "ck_pm_schedules_first_due_mode_valid",
        "pm_schedules",
        schema="pm",
        type_="check",
    )
    op.drop_column("pm_schedules", "config_version", schema="pm")
    op.drop_column("pm_schedules", "missed_cycles_total", schema="pm")
    op.drop_column("pm_schedules", "next_evaluation_due_at", schema="pm")
    op.drop_column("pm_schedules", "last_evaluated_at", schema="pm")
    op.drop_column("pm_schedules", "resumed_at", schema="pm")
    op.drop_column("pm_schedules", "location_id_snapshot", schema="pm")
    op.drop_column("pm_schedules", "first_due_mode", schema="pm")

    op.drop_constraint(
        "ck_assignment_batches_first_due_mode_valid",
        "assignment_batches",
        schema="pm",
        type_="check",
    )
    op.drop_column("assignment_batches", "resumed_by_user_id", schema="pm")
    op.drop_column("assignment_batches", "resumed_at", schema="pm")
    op.drop_column("assignment_batches", "first_due_mode", schema="pm")

    op.execute("DROP SEQUENCE IF EXISTS pm.occurrence_code_seq;")
