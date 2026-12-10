"""Pydantic schemas for the Vendors module."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


def _strip_required(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Field cannot be blank")
    return cleaned


def _strip_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class VendorCreateRequest(BaseModel):
    """Request payload for creating a vendor."""

    vendor_code: str | None = Field(default=None, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    contact_person: str = Field(..., min_length=1, max_length=150)
    email: EmailStr
    phone: str = Field(..., min_length=1, max_length=50)
    website: str | None = Field(default=None, max_length=500)
    address: str = Field(..., min_length=1, max_length=500)
    city: str = Field(..., min_length=1, max_length=120)
    state: str = Field(..., min_length=1, max_length=120)
    country: str = Field(..., min_length=1, max_length=120)
    postal_code: str = Field(..., min_length=1, max_length=40)

    @field_validator(
        "name",
        "contact_person",
        "phone",
        "address",
        "city",
        "state",
        "country",
        "postal_code",
    )
    @classmethod
    def validate_required_text(cls, v: str) -> str:
        return _strip_required(v)

    @field_validator("vendor_code", "website")
    @classmethod
    def validate_optional_text(cls, v: str | None) -> str | None:
        return _strip_optional(v)


class VendorUpdateRequest(BaseModel):
    """Request payload for updating an existing vendor."""

    vendor_code: str | None = Field(default=None, max_length=64)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    contact_person: str | None = Field(default=None, min_length=1, max_length=150)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, min_length=1, max_length=50)
    website: str | None = Field(default=None, max_length=500)
    address: str | None = Field(default=None, min_length=1, max_length=500)
    city: str | None = Field(default=None, min_length=1, max_length=120)
    state: str | None = Field(default=None, min_length=1, max_length=120)
    country: str | None = Field(default=None, min_length=1, max_length=120)
    postal_code: str | None = Field(default=None, min_length=1, max_length=40)
    is_active: bool | None = None

    @field_validator(
        "vendor_code",
        "name",
        "contact_person",
        "phone",
        "address",
        "city",
        "state",
        "country",
        "postal_code",
    )
    @classmethod
    def validate_non_blank_if_set(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _strip_required(v)

    @field_validator("website")
    @classmethod
    def validate_optional_website(cls, v: str | None) -> str | None:
        return _strip_optional(v)


class VendorOut(BaseModel):
    """Serialized vendor response DTO."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    vendor_code: str
    name: str
    contact_person: str
    email: str
    phone: str
    website: str | None = None
    address: str
    city: str
    state: str
    country: str
    postal_code: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class VendorBulkCreateRequest(BaseModel):
    """Bulk JSON creation payload from the editable import preview."""

    vendors: list[VendorCreateRequest] = Field(..., min_length=1, max_length=500)


class VendorBulkRowError(BaseModel):
    """Row-level error reported during bulk vendor import."""

    row: int
    name: str | None = None
    error: str


class VendorBulkImportResponse(BaseModel):
    """Result summary for bulk vendor upload / creation."""

    created_count: int
    failed_count: int
    errors: list[VendorBulkRowError] = Field(default_factory=list)
    created_vendors: list[VendorOut] = Field(default_factory=list)
