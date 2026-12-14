"""Versioned event envelope and payload schemas."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Generic, Literal, TypeVar
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.crypto import EncryptedTokenEnvelope

T = TypeVar("T")


class EventEnvelope(BaseModel, Generic[T]):
    """Standardized event envelope contract across all MaintOps services."""

    model_config = ConfigDict(frozen=True)

    event_id: UUID = Field(default_factory=uuid4)
    event_type: str
    event_version: int = 1
    occurred_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    producer: str = "main-backend"
    aggregate_type: str
    aggregate_id: str
    organization_id: UUID | None = None
    correlation_id: str | None = None
    payload: T


class UserInvitedV1Payload(BaseModel):
    """Payload for user.invited.v1 event."""

    model_config = ConfigDict(frozen=True)

    invitation_id: UUID
    invited_user_id: UUID
    recipient_email: str
    invited_by_user_id: UUID
    organization_id: UUID
    expires_at: datetime


class OrganizationSetupCompletedV1Payload(BaseModel):
    """Payload for organization.setup_completed.v1 event."""

    model_config = ConfigDict(frozen=True)

    organization_id: UUID
    organization_name: str
    initial_admin_user_id: UUID
    initial_admin_email: str
    setup_completed_at: datetime


class UserWelcomeV1Payload(BaseModel):
    """Payload for user.welcome.v1 event."""

    model_config = ConfigDict(frozen=True)

    user_id: UUID
    organization_id: UUID
    recipient_email: str
    display_name: str | None = None
    activated_at: datetime


# ── Version 2 Business Event Contracts (Phase 6) ─────────────────────────────


class UserInvitedV2Payload(BaseModel):
    """Payload for user.invited.v2 event."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    invitation_id: UUID
    invited_user_id: UUID
    recipient_email: str
    invited_by_user_id: UUID
    inviter_display_name: str
    organization_id: UUID
    organization_name: str
    roles: list[str] = Field(default_factory=list)
    expires_at: datetime
    encrypted_token: EncryptedTokenEnvelope


class OrganizationSetupCompletedV2Payload(BaseModel):
    """Payload for organization.setup_completed.v2 event."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    organization_name: str
    initial_admin_user_id: UUID
    initial_admin_email: str
    initial_admin_display_name: str | None = None
    setup_completed_at: datetime


class UserWelcomeV2Payload(BaseModel):
    """Payload for user.welcome.v2 event."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    user_id: UUID
    organization_id: UUID
    organization_name: str
    recipient_email: str
    display_name: str
    activated_at: datetime


# ── Phase 4 PM <-> Core Work Order Integration Contracts ─────────────────────


class PmOccurrenceCheckpointSnapshotPayload(BaseModel):
    """Immutable checkpoint snapshot carried from a PM occurrence into a Core Work Order."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    occurrence_checkpoint_rule_id: UUID
    schedule_checkpoint_rule_id: UUID
    template_group_id: UUID
    template_checkpoint_id: UUID
    checkpoint_code: str = Field(..., min_length=1, max_length=80)
    group_name: str = Field(..., min_length=1, max_length=160)
    prompt: str = Field(..., min_length=1)
    response_type: Literal["BOOLEAN", "NUMERIC", "TEXT"]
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


class PmWorkOrderCreateRequestedV1Payload(BaseModel):
    """Authoritative command payload for ``pm.work_order.create.requested.v1`` (OD-4.3)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    pm_occurrence_id: UUID
    pm_occurrence_code: str = Field(..., min_length=1, max_length=32)
    pm_schedule_id: UUID
    pm_schedule_code: str | None = None
    pm_assignment_batch_id: UUID
    pm_assignment_batch_code: str | None = None
    idempotency_key: str = Field(..., min_length=1, max_length=200)
    work_type: Literal["PM"] = "PM"
    source_type: Literal["PM_OCCURRENCE"] = "PM_OCCURRENCE"
    priority: Literal["MEDIUM"] = "MEDIUM"
    asset_id: UUID
    asset_code_snapshot: str | None = None
    asset_name_snapshot: str | None = None
    location_id_snapshot: UUID | None = None
    assignee_type: Literal["USER", "TEAM"]
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name_snapshot: str | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str = Field(..., min_length=1, max_length=32)
    checklist_template_name_snapshot: str = Field(..., min_length=1, max_length=160)
    checklist_version_number_snapshot: int = Field(..., ge=1)
    due_at: datetime
    scheduled_start_at: datetime | None = None
    timezone_snapshot: str = Field(..., min_length=1, max_length=64)
    trigger_reason: str = Field(..., min_length=1, max_length=32)
    checkpoint_rules: list[PmOccurrenceCheckpointSnapshotPayload] = Field(..., min_length=1)
    schedule_config_snapshot: dict[str, Any] = Field(default_factory=dict)


class PmChecklistSourceSnapshotV2Payload(BaseModel):
    """Typed Checklist source snapshot carried in V2 PM Work Order creation commands."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code: str = Field(..., min_length=1, max_length=32)
    checklist_template_name: str = Field(..., min_length=1, max_length=160)
    checklist_version_number: int = Field(..., ge=1)
    display_order: int = Field(..., ge=1)


class PmOccurrenceCheckpointSnapshotV2Payload(BaseModel):
    """Immutable per-checkpoint snapshot with full Checklist/version provenance (V2)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    occurrence_checkpoint_rule_id: UUID
    schedule_checkpoint_rule_id: UUID
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code: str = Field(..., min_length=1, max_length=32)
    checklist_template_name: str = Field(..., min_length=1, max_length=160)
    checklist_version_number: int = Field(..., ge=1)
    template_group_id: UUID
    template_checkpoint_id: UUID
    checkpoint_code: str = Field(..., min_length=1, max_length=80)
    group_name: str = Field(..., min_length=1, max_length=160)
    prompt: str = Field(..., min_length=1)
    response_type: Literal["BOOLEAN", "NUMERIC", "TEXT"]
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


class PmWorkOrderCreateRequestedV2Payload(BaseModel):
    """Authoritative V2 command payload for ``pm.work_order.create.requested.v2`` (Stage S3)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    pm_occurrence_id: UUID
    pm_occurrence_code: str = Field(..., min_length=1, max_length=32)
    pm_schedule_id: UUID
    pm_schedule_code: str | None = None
    pm_assignment_batch_id: UUID
    pm_assignment_batch_code: str | None = None
    idempotency_key: str = Field(..., min_length=1, max_length=200)
    work_type: Literal["PM"] = "PM"
    source_type: Literal["PM_OCCURRENCE"] = "PM_OCCURRENCE"
    priority: Literal["MEDIUM"] = "MEDIUM"
    asset_id: UUID
    asset_code_snapshot: str | None = None
    asset_name_snapshot: str | None = None
    location_id_snapshot: UUID | None = None
    assignee_type: Literal["USER", "TEAM"]
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name_snapshot: str | None = None
    checklist_template_id: UUID
    checklist_template_version_id: UUID
    checklist_template_code_snapshot: str = Field(..., min_length=1, max_length=32)
    checklist_template_name_snapshot: str = Field(..., min_length=1, max_length=160)
    checklist_version_number_snapshot: int = Field(..., ge=1)
    is_multi_checklist: bool
    checklist_sources: list[PmChecklistSourceSnapshotV2Payload] = Field(..., min_length=1)
    due_at: datetime
    scheduled_start_at: datetime | None = None
    timezone_snapshot: str = Field(..., min_length=1, max_length=64)
    trigger_reason: str = Field(..., min_length=1, max_length=32)
    checkpoint_rules: list[PmOccurrenceCheckpointSnapshotV2Payload] = Field(..., min_length=1)
    schedule_config_snapshot: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _validate_multi_checklist_provenance(self) -> PmWorkOrderCreateRequestedV2Payload:
        sources_by_ver: dict[UUID, PmChecklistSourceSnapshotV2Payload] = {}
        for src in self.checklist_sources:
            if src.checklist_template_version_id in sources_by_ver:
                raise ValueError(
                    "Duplicate checklist_template_version_id in checklist_sources: "
                    f"{src.checklist_template_version_id}"
                )
            sources_by_ver[src.checklist_template_version_id] = src

        expected_multi = len(self.checklist_sources) > 1
        if self.is_multi_checklist != expected_multi:
            raise ValueError(
                f"is_multi_checklist={self.is_multi_checklist} does not match "
                f"len(checklist_sources)={len(self.checklist_sources)}"
            )

        primary = self.checklist_sources[0]
        if (
            self.checklist_template_id != primary.checklist_template_id
            or self.checklist_template_version_id != primary.checklist_template_version_id
        ):
            raise ValueError(
                "Primary scalar checklist fields must match checklist_sources[0]"
            )

        seen_checkpoints: set[tuple[UUID, UUID]] = set()
        represented_versions: set[UUID] = set()
        for rule in self.checkpoint_rules:
            src_match = sources_by_ver.get(rule.checklist_template_version_id)
            if src_match is None or src_match.checklist_template_id != rule.checklist_template_id:
                raise ValueError(
                    f"Checkpoint {rule.template_checkpoint_id} references undeclared "
                    f"source ({rule.checklist_template_id}, {rule.checklist_template_version_id})"
                )
            if (
                src_match.checklist_template_code != rule.checklist_template_code
                or src_match.checklist_template_name != rule.checklist_template_name
                or src_match.checklist_version_number != rule.checklist_version_number
            ):
                raise ValueError(
                    f"Checkpoint {rule.template_checkpoint_id} source metadata conflicts "
                    "with checklist_sources entry"
                )
            cp_key = (rule.checklist_template_version_id, rule.template_checkpoint_id)
            if cp_key in seen_checkpoints:
                raise ValueError(f"Duplicate checkpoint identity in V2 payload: {cp_key}")
            seen_checkpoints.add(cp_key)
            represented_versions.add(rule.checklist_template_version_id)

        if len(represented_versions) != len(sources_by_ver):
            missing = sorted(map(str, set(sources_by_ver) - represented_versions))
            raise ValueError(
                f"checklist_sources contains sources with no due checkpoints: {missing}"
            )
        return self


class WorkOrderPmCreatedV1Payload(BaseModel):
    """Confirmation payload for ``work_order.pm_created.v1`` emitted by Core."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    work_order_id: UUID
    work_order_number: str
    work_order_status: str
    requires_verification: bool
    pm_occurrence_id: UUID
    pm_schedule_id: UUID
    pm_assignment_batch_id: UUID
    idempotency_key: str
    asset_id: UUID
    created_at: datetime


class WorkOrderPmGenerationRejectedV1Payload(BaseModel):
    """Permanent business rejection payload for ``work_order.pm_generation_rejected.v1``."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    pm_occurrence_id: UUID
    pm_schedule_id: UUID
    pm_assignment_batch_id: UUID
    idempotency_key: str
    error_code: str
    reason: str
    rejected_at: datetime


class WorkOrderPmVerifiedV1Payload(BaseModel):
    """Qualifying PM completion milestone when ``requires_verification = TRUE``."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    work_order_id: UUID
    work_order_number: str
    pm_occurrence_id: UUID
    pm_schedule_id: UUID
    pm_assignment_batch_id: UUID
    asset_id: UUID
    requires_verification: Literal[True] = True
    verified_at: datetime
    verified_by_user_id: UUID | None = None


class WorkOrderPmClosedV1Payload(BaseModel):
    """Qualifying PM completion milestone when ``requires_verification = FALSE``."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    work_order_id: UUID
    work_order_number: str
    pm_occurrence_id: UUID
    pm_schedule_id: UUID
    pm_assignment_batch_id: UUID
    asset_id: UUID
    requires_verification: Literal[False] = False
    closed_at: datetime
    closed_by_user_id: UUID | None = None


class WorkOrderPmCancelledV1Payload(BaseModel):
    """Cancellation lifecycle event emitted when a PM-origin Work Order is cancelled."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    work_order_id: UUID
    work_order_number: str
    pm_occurrence_id: UUID
    pm_schedule_id: UUID
    pm_assignment_batch_id: UUID
    asset_id: UUID
    cancelled_at: datetime
    cancelled_by_user_id: UUID | None = None
    cancellation_reason: str


class WorkOrderLifecycleNotificationV1Payload(BaseModel):
    """Notification payload for Work Order lifecycle transitions."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    work_order_id: UUID
    work_order_number: str
    title: str
    status: str
    previous_status: str | None = None
    priority: str
    work_type: str
    source_type: str
    asset_id: UUID
    asset_name: str | None = None
    asset_code: str | None = None
    actor_user_id: UUID | None = None
    actor_name: str | None = None
    assignee_type: str | None = None
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name: str | None = None
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    reason: str | None = None
    occurred_at: datetime


class PmAssignmentActivatedNotificationV1Payload(BaseModel):
    """Notification payload emitted when a PM Assignment Batch is activated."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    batch_id: UUID
    batch_code: str
    batch_name: str | None = None
    actor_user_id: UUID | None = None
    actor_name: str | None = None
    assignee_type: str
    assignee_user_id: UUID | None = None
    assignee_team_id: UUID | None = None
    assignee_name: str | None = None
    asset_count: int = Field(..., ge=1)
    asset_names: list[str] = Field(default_factory=list)
    checkpoint_count: int = Field(..., ge=1)
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    activated_at: datetime


class WorkOrderOverdueNotificationV1Payload(BaseModel):
    """Notification payload emitted daily for overdue active Work Orders."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    work_order_id: UUID
    work_order_number: str
    title: str
    status: str
    priority: str
    asset_id: UUID
    asset_name: str | None = None
    asset_code: str | None = None
    due_at: datetime
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    occurred_at: datetime
