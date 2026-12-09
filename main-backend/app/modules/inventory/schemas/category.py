"""Pydantic schemas for Parts Inventory Material Categories."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, field_validator

from app.core.validators import validate_name


def _clean_optional_text(value: str | None, *, max_length: int | None = None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if max_length is not None and len(cleaned) > max_length:
        raise ValueError(f"Value must not exceed {max_length} characters.")
    return cleaned


class MaterialCategoryCreateRequest(BaseModel):
    """Payload to create a new material category."""

    model_config = ConfigDict(extra="forbid")

    name: str
    description: str | None = None
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def validate_category_name(cls, v: str) -> str:
        return validate_name(v, max_length=120)

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=1000)


class MaterialCategoryUpdateRequest(BaseModel):
    """Payload to update an existing material category."""

    model_config = ConfigDict(extra="forbid")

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
        return _clean_optional_text(v, max_length=1000)


class MaterialCategoryOut(BaseModel):
    """Material Category API representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    name: str
    description: str | None = None
    is_active: bool
    created_by_user_id: UUID | None = None
    updated_by_user_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class MaterialCategoryListResponse(BaseModel):
    """Paginated Material Categories response."""

    items: list[MaterialCategoryOut]
    total: int
    page: int
    page_size: int
