"""Pydantic schemas for Team Management and Memberships."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, field_validator

from app.core.exceptions import ValidationError
from app.core.validators import validate_name


class TeamExternalMemberInput(BaseModel):
    """External (non-login) member entry when creating an EXTERNAL team."""

    full_name: str
    role_label: str = "MEMBER"

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        return validate_name(v, max_length=120)

    @field_validator("role_label")
    @classmethod
    def validate_role_label(cls, v: str) -> str:
        allowed = {"LEAD", "SUPERVISOR", "MEMBER"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid role '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class TeamCreateRequest(BaseModel):
    """Payload to create an operational maintenance team."""

    name: str
    team_code: str
    description: str | None = None
    team_type: str = "INTERNAL"
    status: str = "ACTIVE"
    member_user_ids: list[UUID] | None = None
    lead_user_id: UUID | None = None
    external_members: list[TeamExternalMemberInput] | None = None

    @field_validator("team_type")
    @classmethod
    def validate_team_type(cls, v: str) -> str:
        allowed = {"INTERNAL", "EXTERNAL"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid team_type '{v}'. Allowed: {sorted(allowed)}")
        return cleaned

    @field_validator("name")
    @classmethod
    def validate_team_name(cls, v: str) -> str:
        return validate_name(v, max_length=120)

    @field_validator("team_code")
    @classmethod
    def validate_code(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not cleaned or len(cleaned) > 40:
            raise ValidationError("Team code must be between 1 and 40 characters.")
        return cleaned

    @field_validator("status")
    @classmethod
    def validate_team_status(cls, v: str) -> str:
        allowed = {"ACTIVE", "INACTIVE", "ARCHIVED"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid status '{v}'. Allowed: {sorted(allowed)}")
        return cleaned

    @field_validator("member_user_ids")
    @classmethod
    def validate_members(cls, v: list[UUID] | None) -> list[UUID] | None:
        if v is not None and len(v) != len(set(v)):
            raise ValidationError("Duplicate member user IDs specified in team creation.")
        return v


class TeamUpdateRequest(BaseModel):
    """Payload to update team details."""

    name: str | None = None
    description: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name_if_present(cls, v: str | None) -> str | None:
        return validate_name(v, max_length=120) if v is not None else None


class TeamStatusUpdateRequest(BaseModel):
    """Payload to transition team operational status."""

    status: str

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        allowed = {"ACTIVE", "INACTIVE", "ARCHIVED"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid status '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class TeamMemberAddRequest(BaseModel):
    """Payload to add an internal user or external member name to a team."""

    user_id: UUID | None = None
    full_name: str | None = None
    membership_role: str = "MEMBER"

    @field_validator("full_name")
    @classmethod
    def validate_external_name(cls, v: str | None) -> str | None:
        return validate_name(v, max_length=120) if v is not None else None

    @field_validator("membership_role")
    @classmethod
    def validate_role(cls, v: str) -> str:
        allowed = {"LEAD", "SUPERVISOR", "MEMBER"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid membership role '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class TeamExternalMemberUpdateRequest(BaseModel):
    """Payload to update an external (non-login) team member's name or role."""

    full_name: str | None = None
    membership_role: str | None = None

    @field_validator("full_name")
    @classmethod
    def validate_external_name(cls, v: str | None) -> str | None:
        return validate_name(v, max_length=120) if v is not None else None

    @field_validator("membership_role")
    @classmethod
    def validate_role(cls, v: str | None) -> str | None:
        if v is None:
            return None
        allowed = {"LEAD", "SUPERVISOR", "MEMBER"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid membership role '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class TeamLeadSetRequest(BaseModel):
    """Payload to assign or remove a team lead."""

    user_id: UUID | None = None


class TeamMemberOut(BaseModel):
    """Team membership representation."""

    model_config = ConfigDict(from_attributes=True)

    user_id: UUID
    user_code: str
    full_name: str
    email: str
    membership_role: str
    joined_at: datetime


class TeamExternalMemberOut(BaseModel):
    """External (non-login) team member representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    full_name: str
    role_label: str
    created_at: datetime


class TeamOut(BaseModel):
    """Summary team representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    team_code: str
    name: str
    description: str | None = None
    team_type: str = "INTERNAL"
    team_lead_user_id: UUID | None = None
    team_lead_name: str | None = None
    status: str
    member_count: int = 0
    created_at: datetime
    updated_at: datetime


class TeamDetailOut(BaseModel):
    """Detailed team representation with member list."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    team_code: str
    name: str
    description: str | None = None
    team_type: str = "INTERNAL"
    team_lead_user_id: UUID | None = None
    team_lead_name: str | None = None
    status: str
    member_count: int = 0
    created_at: datetime
    updated_at: datetime
    members: list[TeamMemberOut] = []
    external_members: list[TeamExternalMemberOut] = []
