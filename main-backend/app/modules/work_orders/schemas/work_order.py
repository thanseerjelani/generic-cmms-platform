"""Pydantic request/response schemas for Core Work Orders (Phase 4 Vertical Slice)."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.work_orders.enums import (
    WorkOrderAssigneeType,
    WorkOrderPriority,
    WorkOrderSourceType,
    WorkOrderStatus,
    WorkType,
)


class WorkOrderAssignmentRequest(BaseModel):
    """Assign or reassign a Work Order to one primary USER or TEAM."""

    model_config = ConfigDict(extra="forbid")

    assignee_type: WorkOrderAssigneeType
    user_id: UUID | None = None
    team_id: UUID | None = None
    reason: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _validate_cardinality(self) -> WorkOrderAssignmentRequest:
        if self.assignee_type == WorkOrderAssigneeType.USER:
            if self.user_id is None or self.team_id is not None:
                raise ValueError("USER assignment requires user_id and forbids team_id.")
        elif self.team_id is None or self.user_id is not None:
            raise ValueError("TEAM assignment requires team_id and forbids user_id.")
        return self


class WorkOrderActionNoteRequest(BaseModel):
    """Optional notes payload for lifecycle transitions (approve, start, resume, complete, etc.)."""

    model_config = ConfigDict(extra="forbid")

    notes: str | None = Field(default=None, max_length=2000)


class WorkOrderHoldRequest(BaseModel):
    """Request payload for putting an in-progress Work Order on hold."""

    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., min_length=1, max_length=1000)


class WorkOrderCancelRequest(BaseModel):
    """Request payload for cancelling a Work Order (mandatory non-empty reason)."""

    model_config = ConfigDict(extra="forbid")

    reason: str = Field(..., min_length=1, max_length=1000)


class WorkOrderOriginOut(BaseModel):
    """Typed provenance representation for a Work Order."""

    model_config = ConfigDict(from_attributes=True)

    source_type: WorkOrderSourceType
    pm_occurrence_id: UUID | None = None
    pm_schedule_id: UUID | None = None
    pm_assignment_batch_id: UUID | None = None
    idempotency_key: str | None = None
    origin_snapshot: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class WorkOrderAssignmentOut(BaseModel):
    """Primary USER or TEAM assignment record."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    assignee_type: WorkOrderAssigneeType
    user_id: UUID | None = None
    team_id: UUID | None = None
    is_active: bool
    assigned_by_user_id: UUID | None = None
    assigned_at: datetime
    released_at: datetime | None = None


class WorkOrderChecklistSourceOut(BaseModel):
    """Immutable source Checklist version snapshot stored inside WorkOrderChecklist."""

    model_config = ConfigDict(from_attributes=True)

    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code: str
    checklist_template_name: str
    checklist_version_number: int
    display_order: int = 1


class WorkOrderChecklistOut(BaseModel):
    """Pinned immutable checklist template version(s) & checkpoint snapshot."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    template_code_snapshot: str
    template_name_snapshot: str
    version_number_snapshot: int
    is_multi_checklist: bool = False
    checklist_sources_snapshot: list[WorkOrderChecklistSourceOut] = Field(default_factory=list)
    checkpoint_rules_snapshot: list[dict[str, Any]] = Field(default_factory=list)
    created_at: datetime

    @model_validator(mode="after")
    def _ensure_sources_snapshot_fallback(self) -> WorkOrderChecklistOut:
        if not self.checklist_sources_snapshot:
            self.checklist_sources_snapshot = [
                WorkOrderChecklistSourceOut(
                    checklist_template_id=self.checklist_template_id,
                    checklist_template_version_id=self.checklist_template_version_id,
                    checklist_template_code=self.template_code_snapshot,
                    checklist_template_name=self.template_name_snapshot,
                    checklist_version_number=self.version_number_snapshot,
                    display_order=1,
                )
            ]
        return self


class WorkOrderStatusHistoryOut(BaseModel):
    """Append-only Work Order status transition entry."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    from_status: str | None = None
    to_status: str
    action: str
    actor_user_id: UUID | None = None
    actor_name: str | None = None
    actor_system: str | None = None
    reason: str | None = None
    correlation_id: str | None = None
    created_at: datetime


class WorkOrderSummaryOut(BaseModel):
    """Summary representation returned by Work Order list endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    work_order_number: str
    organization_id: UUID
    title: str
    description: str | None = None
    work_type: WorkType
    priority: WorkOrderPriority
    source_type: WorkOrderSourceType
    asset_id: UUID
    asset_code: str | None = None
    asset_name: str | None = None
    location_id: UUID | None = None
    assignee_name: str | None = None
    status: WorkOrderStatus
    requires_verification: bool
    requires_approval: bool
    approved_at: datetime | None = None
    scheduled_start_at: datetime | None = None
    due_at: datetime | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    verified_at: datetime | None = None
    closed_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    active_assignment: WorkOrderAssignmentOut | None = None
    pm_occurrence_id: UUID | None = None
    pm_schedule_id: UUID | None = None
    pm_assignment_batch_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class WorkOrderDetailOut(WorkOrderSummaryOut):
    """Full Work Order detail including origin, checklist snapshot, assignments & history."""

    completion_notes: str | None = None
    verification_notes: str | None = None
    closure_notes: str | None = None
    correlation_id: str | None = None
    origin: WorkOrderOriginOut | None = None
    checklist: WorkOrderChecklistOut | None = None
    assignments: list[WorkOrderAssignmentOut] = Field(default_factory=list)
    status_history: list[WorkOrderStatusHistoryOut] = Field(default_factory=list)


class PaginatedWorkOrderListResponse(BaseModel):
    """Paginated Work Order list response."""

    items: list[WorkOrderSummaryOut]
    total: int
    page: int
    page_size: int


# ── Internal PM Reconciliation Lookup Contract ────────────────────────────────


class InternalPmWorkOrderLookupRequest(BaseModel):
    """Service-to-service lookup by organization_id and pm_occurrence_id."""

    model_config = ConfigDict(extra="forbid")

    organization_id: UUID
    pm_occurrence_id: UUID


class InternalPmWorkOrderLookupResponse(BaseModel):
    """Authoritative Core Work Order state for a PM occurrence."""

    found: bool
    work_order_id: UUID | None = None
    work_order_number: str | None = None
    status: WorkOrderStatus | None = None
    requires_verification: bool | None = None
    verified_at: datetime | None = None
    closed_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    idempotency_key: str | None = None
    created_at: datetime | None = None
    qualifying_milestone_reached: Literal["NONE", "VERIFIED", "CLOSED"] = "NONE"


# ── Internal Typed Multi-Checklist Normalization Contracts (Stage S2) ────────


class NormalizedChecklistSourceInput(BaseModel):
    """Authoritative source Checklist version input for Core Work Order validation."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code: str | None = Field(default=None, min_length=1, max_length=32)
    checklist_template_name: str | None = Field(default=None, min_length=1, max_length=160)
    checklist_version_number: int | None = Field(default=None, ge=1)
    display_order: int = Field(default=1, ge=1)


class NormalizedCheckpointRuleInput(BaseModel):
    """Typed checkpoint snapshot with mandatory source Checklist version provenance."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    occurrence_checkpoint_rule_id: UUID
    schedule_checkpoint_rule_id: UUID
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code: str | None = Field(default=None, min_length=1, max_length=32)
    checklist_template_name: str | None = Field(default=None, min_length=1, max_length=160)
    checklist_version_number: int | None = Field(default=None, ge=1)
    template_group_id: UUID
    template_checkpoint_id: UUID
    checkpoint_code: str = Field(..., min_length=1, max_length=80)
    group_name: str = Field(..., min_length=1, max_length=160)
    prompt: str = Field(..., min_length=1)
    response_type: str = Field(..., min_length=1, max_length=20)
    is_required: bool
    instructions: str | None = None
    unit: str | None = None
    expected_value: str | None = None
    display_order: int = Field(..., ge=1)
    frequency_type: Literal["TIME_BASED"] = "TIME_BASED"
    interval_value: int = Field(..., ge=1, le=9999)
    interval_unit: Literal["DAY", "WEEK", "MONTH", "YEAR"]
    photo_evidence_policy: Literal["DISABLED", "OPTIONAL", "REQUIRED"] = "DISABLED"
    video_evidence_policy: Literal["DISABLED", "OPTIONAL", "REQUIRED"] = "DISABLED"
    document_evidence_policy: Literal["DISABLED", "OPTIONAL", "REQUIRED"] = "DISABLED"
    rule_due_at: datetime


class NormalizedPmChecklistInput(BaseModel):
    """Validated multi-Checklist input bundle for Core Work Order creation."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    sources: list[NormalizedChecklistSourceInput] = Field(..., min_length=1)
    checkpoint_rules: list[NormalizedCheckpointRuleInput] = Field(..., min_length=1)


class ValidatedPmChecklistSnapshot(BaseModel):
    """Normalized persistence-ready snapshot produced by Core validation."""

    model_config = ConfigDict(frozen=True)

    primary_template_id: UUID
    primary_version_id: UUID
    primary_template_code: str
    primary_template_name: str
    primary_version_number: int
    is_multi_checklist: bool
    checklist_sources_snapshot: list[dict[str, Any]]
    checkpoint_rules_snapshot: list[dict[str, Any]]
