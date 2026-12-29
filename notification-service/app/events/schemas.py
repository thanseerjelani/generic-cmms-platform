"""Typed event envelope and payload contracts for Notification Service."""

from __future__ import annotations

from typing import Any, Generic, TypeVar
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field

from app.core.crypto import EncryptedTokenEnvelope

T = TypeVar("T")


class EventEnvelope(BaseModel, Generic[T]):
    """Standardized event envelope contract consumed from RabbitMQ with strict extra forbidding."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    event_id: UUID
    event_type: str
    event_version: int = Field(default=1)
    occurred_at: AwareDatetime
    producer: str
    aggregate_type: str
    aggregate_id: str
    organization_id: UUID | None = None
    correlation_id: str | None = None
    payload: T


class UserInvitedV1Payload(BaseModel):
    """Payload contract for user.invited.v1 event with strict extra forbidding."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    invitation_id: UUID
    invited_user_id: UUID
    recipient_email: EmailStr
    invited_by_user_id: UUID
    organization_id: UUID
    expires_at: AwareDatetime


class OrganizationSetupCompletedV1Payload(BaseModel):
    """Payload contract for organization.setup_completed.v1 event with strict extra forbidding."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    organization_name: str = Field(min_length=1)
    initial_admin_user_id: UUID
    initial_admin_email: EmailStr
    setup_completed_at: AwareDatetime


class UserWelcomeV1Payload(BaseModel):
    """Payload contract for user.welcome.v1 event with strict extra forbidding."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    user_id: UUID
    organization_id: UUID
    recipient_email: EmailStr
    display_name: str = Field(min_length=1)
    activated_at: AwareDatetime


# ── Version 2 Business Event Contracts (Phase 6) ─────────────────────────────


class UserInvitedV2Payload(BaseModel):
    """Payload contract for user.invited.v2 event with strict extra forbidding."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    invitation_id: UUID
    invited_user_id: UUID
    recipient_email: EmailStr
    invited_by_user_id: UUID
    inviter_display_name: str = Field(min_length=1)
    organization_id: UUID
    organization_name: str = Field(min_length=1)
    roles: list[str] = Field(default_factory=list)
    expires_at: AwareDatetime
    encrypted_token: EncryptedTokenEnvelope


class OrganizationSetupCompletedV2Payload(BaseModel):
    """Payload contract for organization.setup_completed.v2 event with strict extra forbidding."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    organization_name: str = Field(min_length=1)
    initial_admin_user_id: UUID
    initial_admin_email: EmailStr
    initial_admin_display_name: str | None = None
    setup_completed_at: AwareDatetime


class UserWelcomeV2Payload(BaseModel):
    """Payload contract for user.welcome.v2 event with strict extra forbidding."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    user_id: UUID
    organization_id: UUID
    organization_name: str = Field(min_length=1)
    recipient_email: EmailStr
    display_name: str = Field(min_length=1)
    activated_at: AwareDatetime


class WorkOrderLifecycleNotificationV1Payload(BaseModel):
    """Payload contract for Work Order lifecycle notification events."""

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
    occurred_at: AwareDatetime


class PmAssignmentActivatedNotificationV1Payload(BaseModel):
    """Payload contract for ``pm.assignment.activated.v1``."""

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
    asset_count: int = Field(ge=1)
    asset_names: list[str] = Field(default_factory=list)
    checkpoint_count: int = Field(ge=1)
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    activated_at: AwareDatetime


class InventoryStockRequestCreatedV1Payload(BaseModel):
    """Payload contract for ``inventory.stock_request.created.v1``."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    stock_request_id: UUID
    material_id: UUID
    material_code: str
    material_name: str
    quantity: str
    purpose_of_use: str | None = None
    requested_by_user_id: UUID
    requested_by_name: str
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    occurred_at: AwareDatetime


class InventoryLifecycleNotificationV1Payload(BaseModel):
    """Shared payload for inventory request, return, collection, and tool-issue notices."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    stock_request_id: UUID
    tool_issue_id: UUID | None = None
    material_id: UUID
    material_code: str
    material_name: str
    quantity: str
    actor_user_id: UUID
    actor_name: str
    technician_user_id: UUID
    technician_name: str
    note: str | None = None
    category_label: str | None = None
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    occurred_at: AwareDatetime


class WorkOrderOverdueNotificationV1Payload(BaseModel):
    """Payload contract for ``work_order.overdue.v1``."""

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
    due_at: AwareDatetime
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    occurred_at: AwareDatetime


# Mapping of supported routing keys to payload validation models
SUPPORTED_EVENT_PAYLOAD_MAP: dict[str, type[BaseModel]] = {
    "user.invited.v1": UserInvitedV1Payload,
    "organization.setup_completed.v1": OrganizationSetupCompletedV1Payload,
    "user.welcome.v1": UserWelcomeV1Payload,
    "user.invited.v2": UserInvitedV2Payload,
    "organization.setup_completed.v2": OrganizationSetupCompletedV2Payload,
    "user.welcome.v2": UserWelcomeV2Payload,
    "work_order.assigned.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.approved.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.started.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.held.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.resumed.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.completed.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.verified.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.closed.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.cancelled.v1": WorkOrderLifecycleNotificationV1Payload,
    "work_order.overdue.v1": WorkOrderOverdueNotificationV1Payload,
    "pm.assignment.activated.v1": PmAssignmentActivatedNotificationV1Payload,
    "inventory.stock_request.created.v1": InventoryStockRequestCreatedV1Payload,
    "inventory.stock_request.approved.v1": InventoryLifecycleNotificationV1Payload,
    "inventory.stock_request.rejected.v1": InventoryLifecycleNotificationV1Payload,
    "inventory.stock_request.returned.v1": InventoryLifecycleNotificationV1Payload,
    "inventory.stock_request.collected.v1": InventoryLifecycleNotificationV1Payload,
    "inventory.tool_issue.reported.v1": InventoryLifecycleNotificationV1Payload,
    "inventory.tool_issue.accepted.v1": InventoryLifecycleNotificationV1Payload,
    "inventory.tool_issue.rejected.v1": InventoryLifecycleNotificationV1Payload,
}


def parse_raw_event_payload(event_type: str, raw_payload: dict[str, Any]) -> BaseModel:
    """Validate and parse raw payload into strongly typed event payload model.

    Raises ValidationError if payload does not conform to the schema or contains extra fields.
    """
    model_cls = SUPPORTED_EVENT_PAYLOAD_MAP.get(event_type)
    if not model_cls:
        raise ValueError(f"Unsupported event type for payload validation: {event_type}")
    return model_cls.model_validate(raw_payload)
