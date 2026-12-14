"""Pydantic contracts for Core Work Order Checkpoint Execution & Evidence APIs (Stage 5.2)."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.work_orders.enums import CheckpointResponseStatus, WorkOrderEvidenceType
from app.modules.work_orders.schemas.work_order import WorkOrderDetailOut


class WorkOrderCheckpointResponseOut(BaseModel):
    """Serialized checkpoint execution response."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    work_order_id: UUID
    work_order_checklist_id: UUID
    occurrence_checkpoint_rule_id: UUID | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    template_checkpoint_id: UUID
    checkpoint_code_snapshot: str
    response_type_snapshot: str
    boolean_value: bool | None = None
    numeric_value: Decimal | None = None
    text_value: str | None = None
    remarks: str | None = None
    status: CheckpointResponseStatus
    responded_by_user_id: UUID | None = None
    responded_at: datetime | None = None
    submitted_at: datetime | None = None
    version: int
    created_at: datetime
    updated_at: datetime


class WorkOrderCheckpointEvidenceOut(BaseModel):
    """Serialized evidence association with FileObject metadata (never raw BYTEA)."""

    id: UUID
    work_order_id: UUID
    work_order_checklist_id: UUID
    checklist_template_version_id: UUID
    template_checkpoint_id: UUID
    occurrence_checkpoint_rule_id: UUID | None = None
    evidence_type: WorkOrderEvidenceType
    file_object_id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    uploaded_by_user_id: UUID | None = None
    created_at: datetime
    deleted_at: datetime | None = None


class MissingCheckpointItemOut(BaseModel):
    """Identifies one incomplete or missing checkpoint/evidence item."""

    checklist_template_version_id: UUID
    template_checkpoint_id: UUID
    checkpoint_code: str
    reason: Literal[
        "MISSING_REQUIRED_RESPONSE",
        "MISSING_REQUIRED_PHOTO",
        "MISSING_REQUIRED_VIDEO",
        "MISSING_REQUIRED_DOCUMENT",
    ]


class WorkOrderExecutionCompletenessOut(BaseModel):
    """Authoritative backend-computed execution completeness summary."""

    total_checkpoints: int
    required_checkpoints: int
    required_answered: int
    required_unanswered: int
    optional_answered: int
    missing_required_photo_count: int
    missing_required_video_count: int
    missing_required_document_count: int
    missing_items: list[MissingCheckpointItemOut] = Field(default_factory=list)
    ready_for_submission: bool


class WorkOrderExecutionDetailOut(BaseModel):
    """Full execution payload for a Work Order (no raw BYTEA)."""

    work_order: WorkOrderDetailOut
    responses: list[WorkOrderCheckpointResponseOut] = Field(default_factory=list)
    evidence: list[WorkOrderCheckpointEvidenceOut] = Field(default_factory=list)
    completeness: WorkOrderExecutionCompletenessOut


class CheckpointResponseItemInput(BaseModel):
    """Single checkpoint response item in a batch draft save request."""

    model_config = ConfigDict(extra="forbid")

    checklist_template_version_id: UUID
    template_checkpoint_id: UUID
    boolean_value: bool | None = None
    numeric_value: Decimal | None = None
    text_value: str | None = None
    remarks: str | None = Field(default=None, max_length=2000)
    expected_version: int | None = Field(default=None, ge=1)


class BatchSaveCheckpointResponsesRequest(BaseModel):
    """Batch draft save request for Work Order checkpoint responses."""

    model_config = ConfigDict(extra="forbid")

    responses: list[CheckpointResponseItemInput] = Field(..., min_length=1, max_length=500)


class BatchSaveCheckpointResponsesOut(BaseModel):
    """Result of a transactional batch draft save."""

    responses: list[WorkOrderCheckpointResponseOut]
    completeness: WorkOrderExecutionCompletenessOut


class WorkOrderExecutionSubmitRequest(BaseModel):
    """Optional completion notes when submitting Work Order execution."""

    model_config = ConfigDict(extra="forbid")

    notes: str | None = Field(default=None, max_length=2000)


class WorkOrderSubmissionSummaryOut(BaseModel):
    """Paginated read-only summary row for submitted Work Order checklist executions."""

    work_order_id: UUID
    work_order_number: str
    title: str
    asset_id: UUID
    asset_code: str | None = None
    asset_name: str | None = None
    submitted_by_user_id: UUID | None = None
    submitted_by_name: str | None = None
    assignee_type: str | None = None
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name: str | None = None
    submitted_at: datetime
    status: str
    source_type: str
    checklist_count: int
    checkpoint_count: int
    required_checkpoints: int
    required_answered: int
    evidence_count: int
    is_conforming: bool = True


class PaginatedWorkOrderSubmissionResponse(BaseModel):
    """Paginated list response for Work Order Submission History."""

    items: list[WorkOrderSubmissionSummaryOut]
    total: int
    page: int
    page_size: int
