"""Pydantic schemas for User Management, Invitations, and Role Assignments."""

from __future__ import annotations

from datetime import datetime, time
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.exceptions import ValidationError
from app.core.validators import EmailNormalizer, PasswordValidator, validate_e164_phone, validate_name
from app.modules.access_control.schemas import RoleOut


class UserInviteRequest(BaseModel):
    """Payload to invite a new user to the organization."""

    full_name: str
    email: str
    role_codes: list[str]
    department_id: UUID | None = None
    mobile_number: str | None = None
    employee_id: str | None = None

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        return validate_name(v, max_length=150)

    @field_validator("email")
    @classmethod
    def validate_email_address(cls, v: str) -> str:
        display, _ = EmailNormalizer.normalize(v)
        return display

    @field_validator("role_codes")
    @classmethod
    def validate_roles(cls, v: list[str]) -> list[str]:
        if not v:
            raise ValidationError("At least one role code must be specified.")
        return [r.strip().upper() for r in v]

    @field_validator("mobile_number")
    @classmethod
    def validate_mobile_number(cls, v: str | None) -> str | None:
        return validate_e164_phone(v)


class UserUpdateRequest(BaseModel):
    """Payload to update an existing user's profile."""

    full_name: str | None = None
    preferred_display_name: str | None = None
    department_id: UUID | None = None
    mobile_number: str | None = None
    employee_id: str | None = None

    @field_validator("full_name")
    @classmethod
    def validate_full_name_if_present(cls, v: str | None) -> str | None:
        return validate_name(v, max_length=150) if v is not None else None

    @field_validator("preferred_display_name")
    @classmethod
    def validate_preferred_display_name_if_present(cls, v: str | None) -> str | None:
        if v is not None:
            v = v.strip()
            if not v:
                return None
            return validate_name(v, max_length=150)
        return None

    @field_validator("mobile_number")
    @classmethod
    def validate_mobile_number_if_present(cls, v: str | None) -> str | None:
        return validate_e164_phone(v)

    @field_validator("employee_id")
    @classmethod
    def validate_employee_id_if_present(cls, v: str | None) -> str | None:
        if v is not None:
            v = v.strip()
            return v if v else None
        return None


class MyProfileUpdateRequest(BaseModel):
    """Self-service profile update schema for authenticated users."""

    preferred_display_name: str | None = None

    @field_validator("preferred_display_name")
    @classmethod
    def validate_display_name(cls, v: str | None) -> str | None:
        if v is not None:
            v = v.strip()
            if not v:
                return None
            return validate_name(v, max_length=150)
        return None


class EmailChangeInitiateRequest(BaseModel):
    """Payload to initiate a verified email change."""

    new_email: str

    @field_validator("new_email")
    @classmethod
    def validate_email_format(cls, v: str) -> str:
        display_email, _ = EmailNormalizer.normalize(v)
        return display_email


class EmailChangeVerificationOut(BaseModel):
    """Response for initiated/pending email change verification."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    new_email: str
    status: str
    expires_at: datetime
    created_at: datetime
    dev_raw_token: str | None = None


class EmailChangeVerifyRequest(BaseModel):
    """Payload to verify and activate a new email address."""

    token: str


class UserStatusUpdateRequest(BaseModel):
    """Payload to transition user account status."""

    status: str

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        allowed = {"ACTIVE", "SUSPENDED", "DISABLED"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid status '{v}'. Allowed statuses: {sorted(allowed)}")
        return cleaned


class UserRoleAssignRequest(BaseModel):
    """Payload to assign a role to a user."""

    role_code: str

    @field_validator("role_code")
    @classmethod
    def validate_role_code(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not cleaned:
            raise ValidationError("Role code cannot be empty.")
        return cleaned


class InvitationAcceptRequest(BaseModel):
    """Payload for invitee accepting invitation and activating their account."""

    token: str
    password: str
    confirm_password: str

    @field_validator("password")
    @classmethod
    def validate_password_policy(cls, v: str) -> str:
        return PasswordValidator.validate(v)

    @model_validator(mode="after")
    def verify_password_confirmation(self) -> InvitationAcceptRequest:
        if self.password != self.confirm_password:
            raise ValidationError("Passwords do not match.")
        return self


class InvitationOut(BaseModel):
    """Invitation record representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    user_id: UUID
    invited_by_user_id: UUID
    email: str
    full_name: str = ""
    status: str
    expires_at: datetime
    accepted_at: datetime | None = None
    revoked_at: datetime | None = None
    created_at: datetime
    dev_raw_token: str | None = None


class UserListItem(BaseModel):
    """Summary representation of a user for listings."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_code: str
    organization_id: UUID | None
    full_name: str
    preferred_display_name: str | None = None
    email: str
    mobile_number: str | None = None
    employee_id: str | None = None
    department_id: UUID | None = None
    status: str
    roles: list[str] = []
    created_at: datetime
    last_login_at: datetime | None = None


ShiftResolutionStatus = Literal[
    "DEPARTMENT_SHIFT",
    "ORGANIZATION_DEFAULT",
    "AMBIGUOUS_DEPARTMENT",
    "AMBIGUOUS_ORGANIZATION_DEFAULT",
    "NO_SHIFT",
]


class UserShiftDetailOut(BaseModel):
    """Assigned operational shift metadata for profile and user details."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    shift_code: str
    name: str
    start_time: time
    end_time: time
    crosses_midnight: bool = False
    working_days: list[int] = Field(default_factory=list)


class UserDetailOut(BaseModel):
    """Detailed profile of a user with full role models."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_code: str
    organization_id: UUID | None
    full_name: str
    preferred_display_name: str | None = None
    email: str
    mobile_number: str | None = None
    employee_id: str | None = None
    department_id: UUID | None = None
    status: str
    force_password_change: bool
    email_verified_at: datetime | None = None
    activated_at: datetime | None = None
    last_login_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    roles: list[RoleOut] = []
    shift: UserShiftDetailOut | None = None
    shift_resolution_status: ShiftResolutionStatus | None = None


class UserListResponse(BaseModel):
    """Paginated user list response."""

    items: list[UserListItem]
    total: int
    limit: int
    offset: int


class RoleSummaryOut(BaseModel):
    """Summary representation of a role."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str | None = None
    is_system: bool
    is_active: bool
    organization_id: UUID | None = None


class PermissionWithProvenanceOut(BaseModel):
    """Permission detail including the active assigned roles that grant it."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str | None = None
    description: str | None = None
    module_code: str
    resource_code: str | None = None
    action_code: str | None = None
    assignable_to_custom_roles: bool
    granted_by_roles: list[RoleSummaryOut] = []


class UserEffectivePermissionsOut(BaseModel):
    """Authoritative backend effective permissions calculation with provenance."""

    user_id: UUID
    user_code: str
    roles: list[RoleSummaryOut] = []
    permissions: list[PermissionWithProvenanceOut] = []
    total_permissions: int = 0
    modules: list[str] = []


class MyOrganizationOut(BaseModel):
    """Organization metadata for self-profile."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_code: str
    name: str


class MyDepartmentOut(BaseModel):
    """Department metadata for self-profile."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    department_code: str
    name: str


class MyTeamMembershipOut(BaseModel):
    """Team membership metadata for self-profile."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    team_code: str
    name: str
    membership_role: str
    is_team_lead: bool = False
    joined_at: datetime | None = None


class MyProfileOut(BaseModel):
    """Comprehensive authenticated caller personal profile and employment context."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_code: str
    full_name: str
    preferred_display_name: str | None = None
    email: str
    mobile_number: str | None = None
    employee_id: str | None = None
    status: str
    force_password_change: bool = False
    email_verified_at: datetime | None = None
    activated_at: datetime | None = None
    last_login_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    organization: MyOrganizationOut | None = None
    department: MyDepartmentOut | None = None
    teams: list[MyTeamMembershipOut] = []
    roles: list[RoleOut] = []
    shift: UserShiftDetailOut | None = None
    shift_resolution_status: ShiftResolutionStatus | None = None


