"""Pydantic schemas for Asset Categories."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, field_validator

from app.core.validators import validate_name


class CategoryCreateRequest(BaseModel):
    """Payload to create an asset category."""

    name: str
    description: str | None = None

    @field_validator("name")
    @classmethod
    def validate_category_name(cls, v: str) -> str:
        return validate_name(v, max_length=120)

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class CategoryUpdateRequest(BaseModel):
    """Payload to update an asset category."""

    name: str | None = None
    description: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name_if_present(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return validate_name(v, max_length=120)

    @field_validator("description")
    @classmethod
    def validate_description_if_present(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class CategoryOut(BaseModel):
    """Asset Category representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    name: str
    description: str | None = None
    is_active: bool
    is_system_defined: bool = False
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None = None


class CategoryListResponse(BaseModel):
    """Paginated or listed categories response."""

    items: list[CategoryOut]
    total: int
