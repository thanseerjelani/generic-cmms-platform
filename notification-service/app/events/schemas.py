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


# Mapping of supported routing keys to payload validation models
SUPPORTED_EVENT_PAYLOAD_MAP: dict[str, type[BaseModel]] = {
    "user.invited.v1": UserInvitedV1Payload,
    "organization.setup_completed.v1": OrganizationSetupCompletedV1Payload,
    "user.welcome.v1": UserWelcomeV1Payload,
    "user.invited.v2": UserInvitedV2Payload,
    "organization.setup_completed.v2": OrganizationSetupCompletedV2Payload,
    "user.welcome.v2": UserWelcomeV2Payload,
}


def parse_raw_event_payload(event_type: str, raw_payload: dict[str, Any]) -> BaseModel:
    """Validate and parse raw payload into strongly typed event payload model.

    Raises ValidationError if payload does not conform to the schema or contains extra fields.
    """
    model_cls = SUPPORTED_EVENT_PAYLOAD_MAP.get(event_type)
    if not model_cls:
        raise ValueError(f"Unsupported event type for payload validation: {event_type}")
    return model_cls.model_validate(raw_payload)
