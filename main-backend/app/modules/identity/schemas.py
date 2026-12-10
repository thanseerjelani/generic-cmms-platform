"""Pydantic request and response schemas for Identity, Setup, and Auth."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, field_validator, model_validator

from app.core.exceptions import ValidationError
from app.core.validators import (
    EmailNormalizer,
    PasswordValidator,
    validate_country_code,
    validate_iana_timezone,
    validate_industry,
    validate_iso_currency,
    validate_name,
    validate_organization_type,
    validate_team_size_range,
)
from app.modules.access_control.schemas import RoleOut

# ── Setup schemas ─────────────────────────────────────────────────────────────


class SetupStatusResponse(BaseModel):
    """Current state of system installation setup."""

    state: str
    bootstrap_open: bool


class AdminRegisterRequest(BaseModel):
    """Initial administrator registration request during bootstrap."""

    full_name: str
    preferred_display_name: str | None = None
    email: str
    password: str
    confirm_password: str

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        return validate_name(v, max_length=150)

    @field_validator("password")
    @classmethod
    def validate_password_policy(cls, v: str) -> str:
        return PasswordValidator.validate(v)

    @field_validator("email")
    @classmethod
    def validate_email_address(cls, v: str) -> str:
        display, _ = EmailNormalizer.normalize(v)
        return display

    @model_validator(mode="after")
    def verify_password_confirmation(self) -> AdminRegisterRequest:
        if self.password != self.confirm_password:
            raise ValidationError("Passwords do not match.")
        return self


class SetupResumeRequest(BaseModel):
    """Credentials required to resume in-progress organization setup."""

    email: str
    password: str


class SetupTokenResponse(BaseModel):
    """Setup-scoped token response."""

    setup_token: str
    token_type: str = "bearer"
    expires_in: int


class OrgSetupRequest(BaseModel):
    """Organization creation parameters during setup finalization."""

    name: str
    industry: str
    country_code: str
    organization_type: str = "Company"
    timezone: str = "Asia/Kolkata"
    currency_code: str = "INR"
    estimated_team_size_range: str | None = None
    organization_age_years: int | None = None
    website: AnyHttpUrl | None = None
    address: str | None = None

    # Settings fields
    mandatory_site_for_assets: bool = False
    only_allow_leaf_locations: bool = False
    allow_unassigned_members_to_contribute_to_work_order: bool = False
    working_days: list[int] = [1, 2, 3, 4, 5]
    default_work_order_priority: str = "MEDIUM"
    require_work_order_approval: bool = False

    @field_validator("name")
    @classmethod
    def validate_org_name(cls, v: str) -> str:
        return validate_name(v, max_length=100)

    @field_validator("industry")
    @classmethod
    def validate_org_industry(cls, v: str) -> str:
        return validate_industry(v)

    @field_validator("country_code")
    @classmethod
    def validate_org_country(cls, v: str) -> str:
        return validate_country_code(v)

    @field_validator("organization_type")
    @classmethod
    def validate_org_type(cls, v: str) -> str:
        return validate_organization_type(v)

    @field_validator("timezone")
    @classmethod
    def validate_org_timezone(cls, v: str) -> str:
        return validate_iana_timezone(v)

    @field_validator("currency_code")
    @classmethod
    def validate_org_currency(cls, v: str) -> str:
        return validate_iso_currency(v)

    @field_validator("estimated_team_size_range")
    @classmethod
    def validate_org_team_size(cls, v: str | None) -> str | None:
        if v is not None:
            return validate_team_size_range(v)
        return v

    @field_validator("organization_age_years")
    @classmethod
    def validate_age_years(cls, v: int | None) -> int | None:
        if v is not None and v < 0:
            raise ValueError("organization_age_years must be non-negative.")
        return v


# ── Auth schemas ──────────────────────────────────────────────────────────────


class LoginRequest(BaseModel):
    """User credentials for authentication."""

    email: str
    password: str


class TokenResponse(BaseModel):
    """Successful authentication response."""

    access_token: str
    token_type: str = "bearer"
    expires_in: int


class RefreshResponse(BaseModel):
    """Token refresh response."""

    access_token: str
    token_type: str = "bearer"
    expires_in: int


class ChangePasswordRequest(BaseModel):
    """User password change request."""

    current_password: str
    new_password: str
    confirm_password: str

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v: str) -> str:
        return PasswordValidator.validate(v)

    @model_validator(mode="after")
    def verify_password_confirmation(self) -> ChangePasswordRequest:
        if self.new_password != self.confirm_password:
            raise ValidationError("Passwords do not match.")
        return self


# ── Output representation schemas ─────────────────────────────────────────────


class UserOut(BaseModel):
    """Public user information."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_code: str
    organization_id: UUID | None
    full_name: str
    preferred_display_name: str | None = None
    email: str
    mobile_number: str | None = None
    employee_id: str | None = None
    status: str
    created_at: datetime
    last_login_at: datetime | None = None


class MeResponse(BaseModel):
    """Complete profile of the currently authenticated caller."""

    user: UserOut
    roles: list[RoleOut]
    effective_permissions: list[str]


class OrganizationOut(BaseModel):
    """Public organization profile."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_code: str
    name: str
    industry: str
    country_code: str
    organization_type: str
    website: str | None = None
    address: str | None = None
    timezone: str
    currency_code: str
    estimated_team_size_range: str | None = None
    organization_age_years: int | None = None
    logo_object_key: str | None = None
    status: str
    created_at: datetime


class OrgSettingsOut(BaseModel):
    """Organization operational settings."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    mandatory_site_for_assets: bool
    only_allow_leaf_locations: bool
    allow_unassigned_members_to_contribute_to_work_order: bool
    working_days: list[int]
    default_work_order_priority: str
    require_work_order_approval: bool
    require_work_order_verification: bool
    settings_json: dict[str, Any]


class OrgUpdateRequest(BaseModel):
    """Allow-listed fields for updating organization profile."""

    name: str | None = None
    industry: str | None = None
    country_code: str | None = None
    organization_type: str | None = None
    timezone: str | None = None
    currency_code: str | None = None
    estimated_team_size_range: str | None = None
    organization_age_years: int | None = None
    website: AnyHttpUrl | None = None
    address: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name_if_present(cls, v: str | None) -> str | None:
        return validate_name(v, max_length=100) if v is not None else None

    @field_validator("industry")
    @classmethod
    def validate_industry_if_present(cls, v: str | None) -> str | None:
        return validate_industry(v) if v is not None else None

    @field_validator("country_code")
    @classmethod
    def validate_country_if_present(cls, v: str | None) -> str | None:
        return validate_country_code(v) if v is not None else None

    @field_validator("organization_type")
    @classmethod
    def validate_type_if_present(cls, v: str | None) -> str | None:
        return validate_organization_type(v) if v is not None else None

    @field_validator("timezone")
    @classmethod
    def validate_timezone_if_present(cls, v: str | None) -> str | None:
        return validate_iana_timezone(v) if v is not None else None

    @field_validator("currency_code")
    @classmethod
    def validate_currency_if_present(cls, v: str | None) -> str | None:
        return validate_iso_currency(v) if v is not None else None

    @field_validator("estimated_team_size_range")
    @classmethod
    def validate_team_size_if_present(cls, v: str | None) -> str | None:
        return validate_team_size_range(v) if v is not None else None

    @field_validator("organization_age_years")
    @classmethod
    def validate_age_if_present(cls, v: int | None) -> int | None:
        if v is not None and v < 0:
            raise ValueError("organization_age_years must be non-negative.")
        return v


class OrgSettingsUpdateRequest(BaseModel):
    """Allow-listed fields for updating organization settings."""

    mandatory_site_for_assets: bool | None = None
    only_allow_leaf_locations: bool | None = None
    allow_unassigned_members_to_contribute_to_work_order: bool | None = None
    working_days: list[int] | None = None
    default_work_order_priority: str | None = None
    require_work_order_approval: bool | None = None
    require_work_order_verification: bool | None = None
    settings_json: dict[str, Any] | None = None
