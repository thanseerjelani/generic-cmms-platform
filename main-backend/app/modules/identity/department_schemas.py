"""Pydantic schemas for Department and Shift Management."""

from __future__ import annotations

from datetime import datetime, time
from uuid import UUID

from pydantic import BaseModel, ConfigDict, field_validator

from app.core.exceptions import ValidationError
from app.core.validators import validate_name

# ── Department Schemas ────────────────────────────────────────────────────────


class DepartmentCreateRequest(BaseModel):
    """Payload to create an organizational department."""

    department_code: str
    name: str
    description: str | None = None
    default_location_id: UUID | None = None
    address: str | None = None
    status: str = "ACTIVE"

    @field_validator("name")
    @classmethod
    def validate_dept_name(cls, v: str) -> str:
        return validate_name(v, max_length=120)

    @field_validator("department_code")
    @classmethod
    def validate_code(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not cleaned or len(cleaned) > 40:
            raise ValidationError("Department code must be between 1 and 40 characters.")
        return cleaned

    @field_validator("address")
    @classmethod
    def validate_address(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        allowed = {"ACTIVE", "INACTIVE", "ARCHIVED"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid status '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class DepartmentUpdateRequest(BaseModel):
    """Payload to update an organizational department."""

    name: str | None = None
    description: str | None = None
    default_location_id: UUID | None = None
    address: str | None = None
    status: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name_if_present(cls, v: str | None) -> str | None:
        return validate_name(v, max_length=120) if v is not None else None

    @field_validator("address")
    @classmethod
    def validate_address_if_present(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @field_validator("status")
    @classmethod
    def validate_status_if_present(cls, v: str | None) -> str | None:
        if v is None:
            return None
        allowed = {"ACTIVE", "INACTIVE", "ARCHIVED"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid status '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class DepartmentOut(BaseModel):
    """Department representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    department_code: str
    name: str
    description: str | None = None
    default_location_id: UUID | None = None
    default_location_name: str | None = None
    default_location_code: str | None = None
    address: str | None = None
    status: str
    created_at: datetime
    updated_at: datetime


# ── Shift Schemas ─────────────────────────────────────────────────────────────


class ShiftCreateRequest(BaseModel):
    """Payload to create an operational shift."""

    shift_code: str
    name: str
    start_time: time
    end_time: time
    crosses_midnight: bool = False
    working_days: list[int] = [1, 2, 3, 4, 5]
    department_id: UUID | None = None
    status: str = "ACTIVE"

    @field_validator("shift_code")
    @classmethod
    def validate_code(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not cleaned or len(cleaned) > 40:
            raise ValidationError("Shift code must be between 1 and 40 characters.")
        return cleaned

    @field_validator("name")
    @classmethod
    def validate_shift_name(cls, v: str) -> str:
        return validate_name(v, max_length=100)

    @field_validator("working_days")
    @classmethod
    def validate_days(cls, v: list[int]) -> list[int]:
        if not v or any(d < 1 or d > 7 for d in v):
            raise ValidationError(
                "working_days must contain integers between 1 and 7 (ISO-8601 weekdays)."
            )
        return sorted(set(v))

    @field_validator("status")
    @classmethod
    def validate_status(cls, v: str) -> str:
        allowed = {"ACTIVE", "INACTIVE"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid status '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class ShiftUpdateRequest(BaseModel):
    """Payload to update an operational shift."""

    name: str | None = None
    start_time: time | None = None
    end_time: time | None = None
    crosses_midnight: bool | None = None
    working_days: list[int] | None = None
    department_id: UUID | None = None
    status: str | None = None

    @field_validator("name")
    @classmethod
    def validate_name_if_present(cls, v: str | None) -> str | None:
        return validate_name(v, max_length=100) if v is not None else None

    @field_validator("working_days")
    @classmethod
    def validate_days_if_present(cls, v: list[int] | None) -> list[int] | None:
        if v is None:
            return None
        if not v or any(d < 1 or d > 7 for d in v):
            raise ValidationError(
                "working_days must contain integers between 1 and 7 (ISO-8601 weekdays)."
            )
        return sorted(set(v))

    @field_validator("status")
    @classmethod
    def validate_status_if_present(cls, v: str | None) -> str | None:
        if v is None:
            return None
        allowed = {"ACTIVE", "INACTIVE"}
        cleaned = v.strip().upper()
        if cleaned not in allowed:
            raise ValidationError(f"Invalid status '{v}'. Allowed: {sorted(allowed)}")
        return cleaned


class ShiftOut(BaseModel):
    """Operational shift representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    department_id: UUID | None = None
    shift_code: str
    name: str
    start_time: time
    end_time: time
    crosses_midnight: bool
    working_days: list[int]
    status: str
    created_at: datetime
    updated_at: datetime
