"""Pydantic schemas for PM Assignment Batches, Asset PM Schedules, and Common Checkpoint Rules.

V1 Assignment Rule:
- Checkpoint selections and Time Based frequencies are configured ONCE at the
  Assignment Batch level (``checkpoint_rules``) and expanded uniformly into
  independent asset-level PM Schedule rule rows for every selected asset in
  ``asset_ids``.
- Per-asset frequency overrides are NOT supported in V1 and are rejected via
  ``ConfigDict(extra="forbid")``.
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    BatchAssetActivationStatus,
    BatchAssetValidationStatus,
    BatchStatus,
    CheckpointResponseType,
    EvidencePolicy,
    FirstDueMode,
    FrequencyType,
    IntervalUnit,
    ScheduleStatus,
    TimezoneSource,
)


def _clean_required(value: str, label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{label} must not be blank.")
    return cleaned


def _clean_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


# ── Write Request Schemas ─────────────────────────────────────────────────────


class CheckpointRuleConfigInput(BaseModel):
    """Common batch-level Time Based frequency and evidence policy rule for one checkpoint."""

    model_config = ConfigDict(extra="forbid")

    template_checkpoint_id: UUID
    checklist_template_version_id: UUID | None = None
    is_required_snapshot: bool | None = None
    frequency_type: FrequencyType = FrequencyType.TIME_BASED
    interval_value: int = Field(..., ge=1, le=9999)
    interval_unit: IntervalUnit
    photo_evidence_policy: EvidencePolicy = EvidencePolicy.DISABLED
    video_evidence_policy: EvidencePolicy = EvidencePolicy.DISABLED
    document_evidence_policy: EvidencePolicy = EvidencePolicy.DISABLED


class AssignmentBatchCreateRequest(BaseModel):
    """Create a DRAFT PM Assignment Batch with one common checkpoint configuration.

    All selected assets in ``asset_ids`` receive independent asset-level PM
    Schedules initialized with identical copies of ``checkpoint_rules``.
    """

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=4000)
    checklist_template_version_id: UUID | None = None
    checklist_template_version_ids: list[UUID] = Field(default_factory=list)
    assignee_type: AssigneeType
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    effective_start_date: date
    first_due_mode: FirstDueMode = FirstDueMode.INTERVAL_AFTER_EFFECTIVE
    asset_ids: list[UUID] = Field(..., min_length=1)
    checkpoint_rules: list[CheckpointRuleConfigInput] = Field(..., min_length=1)

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @field_validator("description")
    @classmethod
    def _validate_description(cls, value: str | None) -> str | None:
        return _clean_optional(value)

    @model_validator(mode="after")
    def _validate_cardinality_assets_and_rules(self) -> AssignmentBatchCreateRequest:
        if self.assignee_type == AssigneeType.TECHNICIAN:
            if self.assignee_user_id is None or self.assignee_team_id is not None:
                raise ValueError(
                    "TECHNICIAN assignment requires assignee_user_id and must omit "
                    "assignee_team_id."
                )
        elif self.assignee_type == AssigneeType.TEAM:
            if self.assignee_team_id is None or self.assignee_user_id is not None:
                raise ValueError(
                    "TEAM assignment requires assignee_team_id and must omit assignee_user_id."
                )

        seen_assets: set[UUID] = set()
        for aid in self.asset_ids:
            if aid in seen_assets:
                raise ValueError(f"Duplicate asset_id '{aid}' in assignment batch.")
            seen_assets.add(aid)

        seen_cps: set[UUID] = set()
        has_version_source = (
            self.checklist_template_version_id is not None
            or len(self.checklist_template_version_ids) > 0
        )
        for rule in self.checkpoint_rules:
            if rule.template_checkpoint_id in seen_cps:
                raise ValueError(
                    f"Duplicate template_checkpoint_id '{rule.template_checkpoint_id}' "
                    "in batch checkpoint_rules."
                )
            seen_cps.add(rule.template_checkpoint_id)
            if rule.checklist_template_version_id is not None:
                has_version_source = True
        if not has_version_source:
            raise ValueError(
                "At least one checklist_template_version_id or checklist_template_version_ids "
                "must be provided."
            )
        return self

    def resolved_version_ids(self) -> list[UUID]:
        ordered: list[UUID] = []
        seen: set[UUID] = set()
        candidates: list[UUID] = []
        if self.checklist_template_version_id is not None:
            candidates.append(self.checklist_template_version_id)
        candidates.extend(self.checklist_template_version_ids)
        for rule in self.checkpoint_rules:
            if rule.checklist_template_version_id is not None:
                candidates.append(rule.checklist_template_version_id)
        for vid in candidates:
            if vid not in seen:
                seen.add(vid)
                ordered.append(vid)
        return ordered


class AssignmentBatchUpdateRequest(AssignmentBatchCreateRequest):
    """Update a DRAFT PM Assignment Batch and propagate common rules to all child schedules."""


class ActivateAssignmentBatchRequest(BaseModel):
    """Activation options for a DRAFT Assignment Batch."""

    model_config = ConfigDict(extra="forbid")

    allow_partial_activation: bool = False


# ── Response Schemas ──────────────────────────────────────────────────────────


class AssignmentBatchChecklistSourceOut(BaseModel):
    """Published Checklist version source included in an Assignment Batch."""

    id: UUID
    assignment_batch_id: UUID
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str
    checklist_template_name_snapshot: str
    checklist_version_number_snapshot: int
    display_order: int
    created_at: datetime


class AssignmentBatchCheckpointRuleOut(BaseModel):
    """Authoritative batch-level common checkpoint & Time Based frequency configuration."""

    id: UUID
    assignment_batch_id: UUID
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
    created_at: datetime
    updated_at: datetime


class ScheduleCheckpointRuleOut(BaseModel):
    """Instantiated asset-level checkpoint rule copied from the batch configuration."""

    id: UUID
    pm_schedule_id: UUID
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
    is_active: bool
    first_due_at: datetime | None = None
    last_completed_at: datetime | None = None
    next_due_at: datetime | None = None
    missed_cycles_count: int = 0
    last_missed_at: datetime | None = None
    last_catchup_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class PmScheduleSummaryOut(BaseModel):
    """Summary representation of one independent asset-level PM Schedule."""

    id: UUID
    schedule_code: str
    organization_id: UUID
    assignment_batch_id: UUID
    asset_id: UUID
    asset_code_snapshot: str | None = None
    asset_name_snapshot: str | None = None
    location_id_snapshot: UUID | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str
    checklist_template_name_snapshot: str
    checklist_version_number_snapshot: int
    assignee_type: AssigneeType
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name_snapshot: str | None = None
    effective_start_date: date
    first_due_mode: FirstDueMode = FirstDueMode.INTERVAL_AFTER_EFFECTIVE
    timezone: str
    timezone_source: TimezoneSource
    status: ScheduleStatus
    checkpoint_rule_count: int
    activated_at: datetime | None = None
    paused_at: datetime | None = None
    resumed_at: datetime | None = None
    archived_at: datetime | None = None
    last_evaluated_at: datetime | None = None
    next_evaluation_due_at: datetime | None = None
    missed_cycles_total: int = 0
    created_by_user_id: UUID
    updated_by_user_id: UUID
    created_at: datetime
    updated_at: datetime


class PmScheduleDetailOut(PmScheduleSummaryOut):
    """Full asset-level PM Schedule including its instantiated checkpoint frequency rules."""

    checkpoint_rules: list[ScheduleCheckpointRuleOut]


class PmScheduleListResponse(BaseModel):
    """Paginated list of asset-level PM Schedules."""

    items: list[PmScheduleSummaryOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class AssignmentBatchAssetOut(BaseModel):
    """Per-asset membership, validation, and activation state inside a batch."""

    id: UUID
    assignment_batch_id: UUID
    asset_id: UUID
    asset_code_snapshot: str | None = None
    asset_name_snapshot: str | None = None
    validation_status: BatchAssetValidationStatus
    activation_status: BatchAssetActivationStatus
    validation_error: str | None = None
    pm_schedule_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class AssignmentBatchSummaryOut(BaseModel):
    """Summary of a PM Assignment Batch for list views."""

    id: UUID
    batch_code: str
    organization_id: UUID
    name: str
    description: str | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str
    checklist_template_name_snapshot: str
    checklist_version_number_snapshot: int
    assignee_type: AssigneeType
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name_snapshot: str | None = None
    effective_start_date: date
    first_due_mode: FirstDueMode = FirstDueMode.INTERVAL_AFTER_EFFECTIVE
    status: BatchStatus
    asset_count: int
    checkpoint_rule_count: int
    valid_asset_count: int
    active_asset_count: int
    rejected_asset_count: int
    activated_at: datetime | None = None
    activated_by_user_id: UUID | None = None
    paused_at: datetime | None = None
    resumed_at: datetime | None = None
    resumed_by_user_id: UUID | None = None
    archived_at: datetime | None = None
    created_by_user_id: UUID
    updated_by_user_id: UUID
    created_at: datetime
    updated_at: datetime
    is_multi_checklist: bool = False
    checklist_sources: list[AssignmentBatchChecklistSourceOut] = Field(default_factory=list)
    activation_compatibility_blocked: bool = False
    activation_compatibility_reason: str | None = None


class AssignmentBatchDetailOut(AssignmentBatchSummaryOut):
    """Full Assignment Batch detail with common checkpoint rules, assets, and schedules."""

    checkpoint_rules: list[AssignmentBatchCheckpointRuleOut]
    batch_assets: list[AssignmentBatchAssetOut]
    schedules: list[PmScheduleDetailOut]


class AssignmentBatchListResponse(BaseModel):
    """Paginated list of PM Assignment Batches."""

    items: list[AssignmentBatchSummaryOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class CheckpointRuleValidationOut(BaseModel):
    """Validation outcome for a single checkpoint frequency & evidence rule on an asset."""

    template_checkpoint_id: UUID
    checkpoint_code: str | None = None
    valid: bool
    is_required_snapshot: bool
    frequency_type: str
    interval_value: int
    interval_unit: str
    photo_evidence_policy: str
    video_evidence_policy: str
    document_evidence_policy: str
    error: str | None = None


class AssetValidationReportOut(BaseModel):
    """Per-asset validation report returned by ``POST /api/v1/pm/assignments/{id}/validate``."""

    asset_id: UUID
    asset_code: str | None = None
    asset_name: str | None = None
    eligible: bool
    validation_status: BatchAssetValidationStatus
    resolved_timezone: str | None = None
    timezone_source: TimezoneSource | None = None
    selected_checkpoint_count: int
    checkpoint_validations: list[CheckpointRuleValidationOut]
    blocking_reasons: list[str]


class AssignmentBatchValidationResponse(BaseModel):
    """Full validation decision for an Assignment Batch."""

    batch_id: UUID
    batch_code: str
    can_activate_all: bool
    can_partially_activate: bool
    template_valid: bool
    template_error: str | None = None
    multi_checklist_compatible: bool = True
    compatibility_error: str | None = None
    assignee_valid: bool
    assignee_error: str | None = None
    valid_asset_count: int
    invalid_asset_count: int
    assets: list[AssetValidationReportOut]
