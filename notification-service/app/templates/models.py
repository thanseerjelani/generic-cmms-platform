"""Typed template data models and validation for Notification Service."""

from __future__ import annotations

from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field

from app.core.crypto import EncryptedTokenEnvelope


class TemplateRenderingError(Exception):
    """Base exception for email template rendering failures."""


class InvalidTemplateDataError(TemplateRenderingError):
    """Raised when template payload data fails validation or is missing required fields."""


class InvitationExpiredError(TemplateRenderingError):
    """Raised when an invitation token or job is expired at render time."""


class UserInvitationTemplateData(BaseModel):
    """Typed payload model for USER_INVITATION v2 email rendering."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    event_version: int = Field(default=2, ge=2, le=2)
    event_id: UUID | str
    invitation_id: UUID | str
    organization_id: UUID | str | None = None
    organization_name: str = Field(min_length=1)
    recipient_email: EmailStr
    invited_by_user_id: UUID | str | None = None
    inviter_display_name: str = Field(min_length=1)
    roles: list[str] = Field(default_factory=list)
    expires_at: AwareDatetime
    encrypted_token: EncryptedTokenEnvelope


class OrganizationSetupCompletedTemplateData(BaseModel):
    """Typed payload model for ORGANIZATION_SETUP_COMPLETED v2 email rendering."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    event_version: int = Field(default=2, ge=2, le=2)
    organization_id: UUID | str
    organization_name: str = Field(min_length=1)
    initial_admin_email: EmailStr
    initial_admin_display_name: str | None = None
    setup_completed_at: AwareDatetime


class UserWelcomeTemplateData(BaseModel):
    """Typed payload model for USER_WELCOME v2 email rendering."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    event_version: int = Field(default=2, ge=2, le=2)
    user_id: UUID | str
    organization_id: UUID | str
    organization_name: str = Field(min_length=1)
    recipient_email: EmailStr
    display_name: str | None = None
    activated_at: AwareDatetime
