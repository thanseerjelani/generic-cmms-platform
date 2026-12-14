"""Pydantic schemas for PM Phase 3 Occurrences, Calendar/Agenda, Diagnostics & Outbox."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    CalendarDueState,
    CalendarItemType,
    CheckpointResponseType,
    EvidencePolicy,
    FrequencyType,
    IntervalUnit,
    OccurrenceStatus,
    OccurrenceTriggerReason,
    SkippedCycleReason,
)


class OccurrenceChecklistSourceOut(BaseModel):
    """Deterministic published Checklist version source snapshot on an occurrence."""

    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code: str
    checklist_template_name: str
    checklist_version_number: int
    display_order: int = 1


class OccurrenceCheckpointRuleOut(BaseModel):
    """Immutable checkpoint rule snapshot included in a PM Schedule Occurrence."""

    id: UUID
    occurrence_id: UUID
    pm_schedule_id: UUID
    schedule_checkpoint_rule_id: UUID
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str
    checklist_template_name_snapshot: str
    checklist_version_number_snapshot: int
    template_group_id: UUID
    template_checkpoint_id: UUID
    checkpoint_code_snapshot: str
    group_name_snapshot: str
    prompt_snapshot: str
    response_type_snapshot: CheckpointResponseType
    is_required_snapshot: bool
    instructions_snapshot: str | None = None
    unit_snapshot: str | None = None
    expected_value_snapshot: str | None = None
    display_order: int
    frequency_type: FrequencyType
    interval_value: int
    interval_unit: IntervalUnit
    photo_evidence_policy: EvidencePolicy
    video_evidence_policy: EvidencePolicy
    document_evidence_policy: EvidencePolicy
    rule_due_at: datetime
    work_order_id: UUID | None = None
    occurrence_status: str | None = None
    is_open: bool
    created_at: datetime


class ScheduleOccurrenceSummaryOut(BaseModel):
    """Summary representation of a durable PM Schedule Occurrence."""

    id: UUID
    occurrence_code: str
    organization_id: UUID
    assignment_batch_id: UUID
    pm_schedule_id: UUID
    asset_id: UUID
    asset_code_snapshot: str | None = None
    asset_name_snapshot: str | None = None
    location_id_snapshot: UUID | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str
    checklist_template_name_snapshot: str
    checklist_version_number_snapshot: int
    is_multi_checklist: bool = False
    checklist_sources_snapshot: list[OccurrenceChecklistSourceOut] = Field(default_factory=list)
    assignee_type: AssigneeType
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name_snapshot: str | None = None
    occurrence_key: str
    idempotency_key: str
    due_at: datetime
    evaluated_at: datetime
    timezone_snapshot: str
    trigger_reason: OccurrenceTriggerReason
    status: OccurrenceStatus
    is_open: bool
    is_overdue: bool
    due_state: CalendarDueState
    checkpoint_count: int
    work_order_id: UUID | None = None
    generation_attempt_count: int = 0
    generation_requested_at: datetime | None = None
    last_reconciled_at: datetime | None = None
    last_generation_error: str | None = None
    completed_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    reissued_from_occurrence_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class ScheduleOccurrenceDetailOut(ScheduleOccurrenceSummaryOut):
    """Detailed PM Schedule Occurrence including immutable checkpoint membership."""

    schedule_config_snapshot: dict[str, Any] = Field(default_factory=dict)
    correlation_id: str | None = None
    checkpoint_rules: list[OccurrenceCheckpointRuleOut] = Field(default_factory=list)


class ScheduleOccurrenceListResponse(BaseModel):
    """Paginated response for PM Schedule Occurrences."""

    items: list[ScheduleOccurrenceSummaryOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class CalendarCheckpointPreviewOut(BaseModel):
    """Compact checkpoint summary attached to a Calendar/Agenda item."""

    schedule_checkpoint_rule_id: UUID
    template_checkpoint_id: UUID
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str
    checklist_template_name_snapshot: str
    checklist_version_number_snapshot: int
    checkpoint_code_snapshot: str
    group_name_snapshot: str
    prompt_snapshot: str
    is_required_snapshot: bool
    frequency_type: FrequencyType
    interval_value: int
    interval_unit: IntervalUnit
    photo_evidence_policy: EvidencePolicy
    video_evidence_policy: EvidencePolicy
    document_evidence_policy: EvidencePolicy
    rule_due_at: datetime
    work_order_id: UUID | None = None
    occurrence_status: str | None = None


class PmCalendarItemOut(BaseModel):
    """Unified persisted Calendar/Agenda item (DG-7).

    Strictly distinguishes:
    - ``item_type = "OCCURRENCE"``: a persisted ``pm.schedule_occurrences`` row.
    - ``item_type = "SCHEDULED_RULE_DUE"``: persisted active checkpoint rule(s)
      whose current ``next_due_at`` falls inside the queried window and is NOT
      already represented by an open occurrence.
    """

    item_type: CalendarItemType
    due_at: datetime
    due_state: CalendarDueState
    is_overdue: bool
    organization_id: UUID
    assignment_batch_id: UUID
    pm_schedule_id: UUID
    schedule_code: str | None = None
    asset_id: UUID
    asset_code_snapshot: str | None = None
    asset_name_snapshot: str | None = None
    location_id_snapshot: UUID | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str
    checklist_template_name_snapshot: str
    checklist_version_number_snapshot: int
    is_multi_checklist: bool = False
    checklist_sources_snapshot: list[OccurrenceChecklistSourceOut] = Field(default_factory=list)
    assignee_type: AssigneeType
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name_snapshot: str | None = None
    timezone_snapshot: str
    occurrence_id: UUID | None = None
    occurrence_code: str | None = None
    occurrence_status: OccurrenceStatus | None = None
    trigger_reason: OccurrenceTriggerReason | None = None
    work_order_id: UUID | None = None
    checkpoint_count: int
    checkpoints: list[CalendarCheckpointPreviewOut] = Field(default_factory=list)


class PmCalendarResponse(BaseModel):
    """Paginated Calendar/Agenda response over a bounded date range (DG-7)."""

    from_at: datetime
    to_at: datetime
    working_days: list[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5])
    items: list[PmCalendarItemOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class TodayAssignedMachineSummaryOut(BaseModel):
    """Server-aggregated due/assigned PM checkpoint summary for one machine."""

    asset_id: UUID
    asset_code_snapshot: str | None = None
    asset_name_snapshot: str | None = None
    pm_schedule_id: UUID
    schedule_code: str | None = None
    assignee_type: AssigneeType
    assignee_name_snapshot: str | None = None
    due_checkpoint_count: int
    overdue_count: int = 0
    checkpoints: list[CalendarCheckpointPreviewOut] = Field(default_factory=list)


class PmTodaySummaryResponse(BaseModel):
    """Server-backed summary for the right-side 'Assigned Checkpoints — Today' panel."""

    as_of: datetime
    window_start: datetime
    window_end: datetime
    machine_count: int
    total_checkpoint_count: int
    machines: list[TodayAssignedMachineSummaryOut] = Field(default_factory=list)


class ScheduleSkippedCycleOut(BaseModel):
    """Durable skipped/missed cycle record (D9)."""

    id: UUID
    pm_schedule_id: UUID
    schedule_checkpoint_rule_id: UUID
    missed_due_at: datetime
    detected_at: datetime
    skipped_cycle_count: int
    reason: SkippedCycleReason
    catchup_occurrence_id: UUID | None = None
    created_at: datetime


class PmEvaluatorDiagnosticsOut(BaseModel):
    """Persisted scheduler diagnostics snapshot (no Phase 7 Prometheus expansion)."""

    active_schedule_count: int
    paused_schedule_count: int
    due_now_schedule_count: int
    open_occurrence_count: int
    overdue_open_occurrence_count: int
    generation_requested_count: int = 0
    generation_failed_count: int = 0
    stale_generation_requested_count: int = 0
    cancelled_held_count: int = 0
    pending_outbox_event_count: int
    total_skipped_cycles: int
    last_evaluated_at: datetime | None = None
    as_of: datetime


class OccurrenceActionRequest(BaseModel):
    """Optional audit note for retry-generation or reissue actions."""

    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=1000)


class PmOccurrenceCreatedV1Payload(BaseModel):
    """MaintOps EventEnvelope payload for ``pm.occurrence.created.v1`` (DG-6)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    occurrence_id: UUID
    occurrence_code: str
    occurrence_key: str
    idempotency_key: str
    assignment_batch_id: UUID
    pm_schedule_id: UUID
    organization_id: UUID
    asset_id: UUID
    location_id_snapshot: UUID | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    assignee_type: str
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    due_at: datetime
    evaluated_at: datetime
    timezone_snapshot: str
    trigger_reason: str
    checkpoint_count: int
    schedule_checkpoint_rule_ids: list[UUID]
