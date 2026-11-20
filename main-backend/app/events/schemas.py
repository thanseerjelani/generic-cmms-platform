"""Versioned event envelope and payload schemas."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Generic, TypeVar
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field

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
