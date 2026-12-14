"""SQLAlchemy models for PM Scheduler Phase 3 (Occurrences, Skipped Cycles & Outbox).

Tables owned strictly by ``pm-scheduler`` in schema ``pm``:
1. ``pm.schedule_occurrences``: Durable asset-specific PM occurrence records.
2. ``pm.occurrence_checkpoint_rules``: Immutable checkpoint membership snapshots with
   partial unique open-occurrence protection (D9 rule #1).
3. ``pm.schedule_skipped_cycles``: Durable audit ledger of skipped/missed cycles (D9).
4. ``pm.outbox_events``: Transactional outbox staging for ``pm.occurrence.created.v1``
   (RabbitMQ publishing is deferred to Phase 4 per DG-6).

STRICT BOUNDARIES:
- Zero cross-service foreign keys to ``core.*``, ``inventory.*``, or ``notifications.*``.
- ``ondelete="RESTRICT"`` on historical occurrence/membership FKs so pause/archive
  or parent operations can never silently cascade-delete historical occurrences.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import PmBase
from app.modules.preventive_maintenance.enums import (
    EvidencePolicy,
    FrequencyType,
    OccurrenceStatus,
    OccurrenceTriggerReason,
    OutboxStatus,
)


class ScheduleOccurrence(PmBase):
    """Durable record of one due evaluation cycle for a single asset's PM Schedule."""

    __tablename__ = "schedule_occurrences"
    __table_args__ = (
        CheckConstraint("btrim(occurrence_code) <> ''", name="code_not_empty"),
        CheckConstraint("btrim(occurrence_key) <> ''", name="key_not_empty"),
        CheckConstraint("btrim(idempotency_key) <> ''", name="idempotency_not_empty"),
        CheckConstraint("btrim(timezone_snapshot) <> ''", name="tz_not_empty"),
        CheckConstraint("checklist_version_number_snapshot >= 1", name="version_positive"),
        CheckConstraint("assignee_type IN ('TECHNICIAN', 'TEAM')", name="assignee_type_valid"),
        CheckConstraint(
            "(assignee_type = 'TECHNICIAN' AND assignee_user_id IS NOT NULL "
            "AND assignee_team_id IS NULL) OR "
            "(assignee_type = 'TEAM' AND assignee_team_id IS NOT NULL "
            "AND assignee_user_id IS NULL)",
            name="assignee_cardinality",
        ),
        CheckConstraint(
            "trigger_reason IN ('SCHEDULED', 'IMMEDIATE_ACTIVATION', 'CATCH_UP_RESUME', "
            "'REISSUED')",
            name="trigger_reason_valid",
        ),
        CheckConstraint(
            "status IN ('DUE', 'GENERATION_REQUESTED', 'GENERATED', "
            "'GENERATION_FAILED', 'COMPLETED', 'CANCELLED', 'SKIPPED')",
            name="status_valid",
        ),
        CheckConstraint(
            "is_open = (status IN ('DUE', 'GENERATION_REQUESTED', "
            "'GENERATED', 'GENERATION_FAILED'))",
            name="is_open_consistent",
        ),
        CheckConstraint("generation_attempt_count >= 0", name="gen_attempts_non_neg"),
        UniqueConstraint("occurrence_code", name="uq_schedule_occurrences_code"),
        UniqueConstraint("occurrence_key", name="uq_schedule_occurrences_key"),
        UniqueConstraint("idempotency_key", name="uq_schedule_occurrences_idempotency_key"),
        Index("ix_schedule_occurrences_org_due", "organization_id", "due_at"),
        Index("ix_schedule_occurrences_schedule_due", "pm_schedule_id", "due_at"),
        Index("ix_schedule_occurrences_org_status_due", "organization_id", "status", "due_at"),
        Index("ix_schedule_occurrences_org_asset_due", "organization_id", "asset_id", "due_at"),
        Index(
            "ix_schedule_occurrences_org_batch_due",
            "organization_id",
            "assignment_batch_id",
            "due_at",
        ),
        Index(
            "ix_schedule_occurrences_org_location_due",
            "organization_id",
            "location_id_snapshot",
            "due_at",
        ),
        Index(
            "uq_schedule_occurrences_reissued_from",
            "reissued_from_occurrence_id",
            unique=True,
            postgresql_where=text("reissued_from_occurrence_id IS NOT NULL"),
        ),
        Index(
            "ix_schedule_occurrences_gen_requested",
            "generation_requested_at",
            postgresql_where=text("status = 'GENERATION_REQUESTED'"),
        ),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    occurrence_code: Mapped[str] = mapped_column(String(32), nullable=False)
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    assignment_batch_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.assignment_batches.id", ondelete="RESTRICT"),
        nullable=False,
    )
    pm_schedule_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.pm_schedules.id", ondelete="RESTRICT"),
        nullable=False,
    )

    # Opaque Core references & immutable snapshots
    asset_id: Mapped[UUID] = mapped_column(nullable=False)
    asset_code_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    asset_name_snapshot: Mapped[str | None] = mapped_column(String(180), nullable=True)
    location_id_snapshot: Mapped[UUID | None] = mapped_column(nullable=True)

    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    checklist_template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    checklist_version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)
    is_multi_checklist: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    checklist_sources_snapshot: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )

    assignee_type: Mapped[str] = mapped_column(String(20), nullable=False)
    assignee_user_id: Mapped[UUID | None] = mapped_column(nullable=True)
    assignee_team_id: Mapped[UUID | None] = mapped_column(nullable=True)
    assignee_name_snapshot: Mapped[str | None] = mapped_column(String(160), nullable=True)

    # Deterministic grouping & idempotency identity
    occurrence_key: Mapped[str] = mapped_column(String(160), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(200), nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    timezone_snapshot: Mapped[str] = mapped_column(String(64), nullable=False)
    trigger_reason: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=OccurrenceTriggerReason.SCHEDULED.value,
        server_default=text("'SCHEDULED'"),
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=OccurrenceStatus.DUE.value,
        server_default=text("'DUE'"),
    )
    is_open: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    schedule_config_snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )

    # Phase 4 Work Order linkage, reconciliation, cancellation & reissue fields
    work_order_id: Mapped[UUID | None] = mapped_column(nullable=True)
    generation_attempt_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    generation_requested_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_reconciled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_generation_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancellation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    reissued_from_occurrence_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pm.schedule_occurrences.id", ondelete="RESTRICT"),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    checkpoint_rules: Mapped[list[OccurrenceCheckpointRule]] = relationship(
        "OccurrenceCheckpointRule",
        back_populates="occurrence",
        order_by="OccurrenceCheckpointRule.display_order",
    )


class OccurrenceCheckpointRule(PmBase):
    """Immutable snapshot of one due checkpoint rule included in a ScheduleOccurrence."""

    __tablename__ = "occurrence_checkpoint_rules"
    __table_args__ = (
        CheckConstraint("btrim(checkpoint_code_snapshot) <> ''", name="cp_code_not_empty"),
        CheckConstraint("btrim(group_name_snapshot) <> ''", name="group_name_not_empty"),
        CheckConstraint("btrim(prompt_snapshot) <> ''", name="prompt_not_empty"),
        CheckConstraint(
            "response_type_snapshot IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="response_type_valid",
        ),
        CheckConstraint("display_order >= 1", name="display_order_positive"),
        CheckConstraint("frequency_type = 'TIME_BASED'", name="frequency_time_based_only"),
        CheckConstraint(
            "interval_value >= 1 AND interval_value <= 9999",
            name="interval_value_range",
        ),
        CheckConstraint(
            "interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')",
            name="interval_unit_valid",
        ),
        CheckConstraint(
            "photo_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="photo_policy_valid",
        ),
        CheckConstraint(
            "video_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="video_policy_valid",
        ),
        CheckConstraint(
            "document_evidence_policy IN ('DISABLED', 'OPTIONAL', 'REQUIRED')",
            name="document_policy_valid",
        ),
        CheckConstraint(
            "checklist_version_number_snapshot >= 1",
            name="version_pos",
        ),
        UniqueConstraint(
            "occurrence_id",
            "schedule_checkpoint_rule_id",
            name="uq_occ_cp_rules_occ_rule",
        ),
        Index(
            "uq_occ_cp_rules_open_per_rule_cycle",
            "pm_schedule_id",
            "schedule_checkpoint_rule_id",
            "rule_due_at",
            unique=True,
            postgresql_where=text("is_open = TRUE"),
        ),
        Index("ix_occ_cp_rules_occurrence_order", "occurrence_id", "display_order"),
        Index("ix_occ_cp_rules_template", "organization_id", "checklist_template_id"),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    occurrence_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.schedule_occurrences.id", ondelete="RESTRICT"),
        nullable=False,
    )
    pm_schedule_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.pm_schedules.id", ondelete="RESTRICT"),
        nullable=False,
    )
    schedule_checkpoint_rule_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.schedule_checkpoint_rules.id", ondelete="RESTRICT"),
        nullable=False,
    )

    # Checkpoint definition & source Checklist provenance snapshot
    checklist_template_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_version_id: Mapped[UUID] = mapped_column(nullable=False)
    checklist_template_code_snapshot: Mapped[str] = mapped_column(String(32), nullable=False)
    checklist_template_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    checklist_version_number_snapshot: Mapped[int] = mapped_column(Integer, nullable=False)
    template_group_id: Mapped[UUID] = mapped_column(nullable=False)
    template_checkpoint_id: Mapped[UUID] = mapped_column(nullable=False)
    checkpoint_code_snapshot: Mapped[str] = mapped_column(String(80), nullable=False)
    group_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    prompt_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    response_type_snapshot: Mapped[str] = mapped_column(String(20), nullable=False)
    is_required_snapshot: Mapped[bool] = mapped_column(Boolean, nullable=False)
    instructions_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit_snapshot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    expected_value_snapshot: Mapped[str | None] = mapped_column(String(120), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)

    # Complete 7-field Phase 2.1 configuration snapshot
    frequency_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=FrequencyType.TIME_BASED.value,
    )
    interval_value: Mapped[int] = mapped_column(Integer, nullable=False)
    interval_unit: Mapped[str] = mapped_column(String(16), nullable=False)
    photo_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )
    video_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )
    document_evidence_policy: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EvidencePolicy.DISABLED.value,
        server_default=text("'DISABLED'"),
    )

    rule_due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    is_open: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )

    occurrence: Mapped[ScheduleOccurrence] = relationship(
        "ScheduleOccurrence",
        back_populates="checkpoint_rules",
    )


class ScheduleSkippedCycle(PmBase):
    """Durable record of skipped/missed historical cycles under D9 catch-up policy."""

    __tablename__ = "schedule_skipped_cycles"
    __table_args__ = (
        CheckConstraint("skipped_cycle_count >= 1", name="count_positive"),
        CheckConstraint(
            "reason IN ('SCHEDULE_PAUSED', 'WORKER_DOWNTIME', 'OPEN_OCCURRENCE_ACTIVE', "
            "'PLANNER_SKIPPED')",
            name="reason_valid",
        ),
        Index("ix_schedule_skipped_cycles_schedule_detected", "pm_schedule_id", "detected_at"),
        Index(
            "ix_schedule_skipped_cycles_rule_detected",
            "schedule_checkpoint_rule_id",
            "detected_at",
        ),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    pm_schedule_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.pm_schedules.id", ondelete="RESTRICT"),
        nullable=False,
    )
    schedule_checkpoint_rule_id: Mapped[UUID] = mapped_column(
        ForeignKey("pm.schedule_checkpoint_rules.id", ondelete="RESTRICT"),
        nullable=False,
    )
    missed_due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    skipped_cycle_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    catchup_occurrence_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pm.schedule_occurrences.id", ondelete="RESTRICT"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class PmOutboxEvent(PmBase):
    """Transactional outbox event row owned by pm-scheduler in schema ``pm`` (DG-6)."""

    __tablename__ = "outbox_events"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED', 'SUPERSEDED')",
            name="status_valid",
        ),
        CheckConstraint("event_version >= 1", name="version_positive"),
        CheckConstraint("attempts >= 0", name="attempts_non_negative"),
        UniqueConstraint("idempotency_key", name="uq_pm_outbox_events_idempotency_key"),
        Index(
            "idx_pm_outbox_events_pending",
            "available_at",
            "created_at",
            postgresql_where=text("status = 'PENDING'"),
        ),
        Index(
            "idx_pm_outbox_events_processing",
            "locked_at",
            postgresql_where=text("status = 'PROCESSING'"),
        ),
        Index("idx_pm_outbox_events_correlation", "correlation_id"),
        Index("idx_pm_outbox_events_aggregate", "aggregate_type", "aggregate_id"),
        {"schema": "pm"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    event_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    aggregate_type: Mapped[str] = mapped_column(String(100), nullable=False)
    aggregate_id: Mapped[str] = mapped_column(String(100), nullable=False)
    organization_id: Mapped[UUID] = mapped_column(nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(200), nullable=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    correlation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    causation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=OutboxStatus.PENDING.value,
        server_default=text("'PENDING'"),
    )
    attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    available_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    locked_by: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    superseded_by_event_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pm.outbox_events.id", ondelete="SET NULL"),
        nullable=True,
    )
    superseded_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
