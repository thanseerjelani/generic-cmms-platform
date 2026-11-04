"""Pydantic schemas for access control (roles and permissions)."""

from __future__ import annotations

import re
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class RoleOut(BaseModel):
    """Public representation of an RBAC Role."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str | None = None
    is_system: bool
    is_active: bool
    is_assignable: bool = False
    organization_id: UUID | None = None


class RoleDetailOut(RoleOut):
    """Detailed representation of an RBAC Role including its permissions."""

    permission_codes: list[str] = []


class RoleCreateResponse(RoleDetailOut):
    """Response returned upon creating a custom role, detailing any excluded template permissions."""

    excluded_permissions: list[str] = []


class RoleCreateRequest(BaseModel):
    """Payload for creating an organization-scoped custom role."""

    name: str = Field(..., min_length=2, max_length=100)
    description: str | None = Field(None, max_length=500)
    code: str | None = Field(None, min_length=2, max_length=50)
    permission_codes: list[str] | None = None
    template_role_code: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Role name must be at least 2 characters.")
        return cleaned

    @field_validator("code")
    @classmethod
    def validate_code(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().upper()
        if not re.match(r"^[A-Z0-9_]{2,50}$", cleaned):
            raise ValueError("Role code must be 2-50 characters alphanumeric and underscores.")
        return cleaned

    @model_validator(mode="after")
    def validate_creation_mode(self) -> RoleCreateRequest:
        has_scratch = self.permission_codes is not None
        has_template = bool(self.template_role_code and self.template_role_code.strip())

        if has_scratch and has_template:
            raise ValueError(
                "Specify either 'permission_codes' (scratch mode) or "
                "'template_role_code' (template mode), not both."
            )
        if not has_scratch and not has_template:
            raise ValueError(
                "Must specify exactly one creation mode: either 'permission_codes' "
                "(create from scratch) or 'template_role_code' (create from template)."
            )
        return self


class RoleUpdateRequest(BaseModel):
    """Payload for updating an organization-scoped custom role."""

    name: str | None = Field(None, min_length=2, max_length=100)
    description: str | None = Field(None, max_length=500)
    permission_codes: list[str] | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Role name must be at least 2 characters.")
        return cleaned


class PermissionOut(BaseModel):
    """Public representation of an RBAC Permission."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    module_code: str
    resource_code: str
    action_code: str
    description: str | None = None
    assignable_to_custom_roles: bool
