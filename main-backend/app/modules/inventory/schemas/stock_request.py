"""Pydantic schemas for inventory stock requests."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StockRequestCreate(BaseModel):
    """Technician request to issue stock after admin approval."""

    model_config = ConfigDict(extra="forbid")

    material_id: UUID
    quantity: Decimal = Field(gt=Decimal("0"))
    purpose_of_use: str | None = None

    @field_validator("purpose_of_use")
    @classmethod
    def clean_purpose(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class StockRequestReview(BaseModel):
    """Admin note when approving or rejecting a request."""

    model_config = ConfigDict(extra="forbid")

    review_note: str | None = None

    @field_validator("review_note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class StockRequestReturn(BaseModel):
    """Technician return of an accepted tool request."""

    model_config = ConfigDict(extra="forbid")

    quantity: Decimal | None = Field(default=None, gt=Decimal("0"))
    remarks: str | None = None

    @field_validator("remarks")
    @classmethod
    def clean_remarks(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class StockRequestOut(BaseModel):
    """Stock request projection for technician and admin lists."""

    id: UUID
    organization_id: UUID
    material_id: UUID
    material_code: str
    material_name: str
    dimensions: str | None = None
    material_type: str | None = None
    purpose_of_use: str | None = None
    requested_by_user_id: UUID
    requested_by_name: str
    quantity: Decimal
    returned_quantity: Decimal
    collected_quantity: Decimal
    issue_quantity: Decimal = Decimal("0")
    pending_return_quantity: Decimal
    remaining_quantity: Decimal
    status: Literal["PENDING", "APPROVED", "REJECTED", "RETURNED"]
    reviewed_by_user_id: UUID | None = None
    reviewed_by_name: str | None = None
    review_note: str | None = None
    return_note: str | None = None
    returned_by_user_id: UUID | None = None
    returned_by_name: str | None = None
    collected_by_user_id: UUID | None = None
    collected_by_name: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None
    returned_at: datetime | None = None
    collected_at: datetime | None = None
    available_quantity: Decimal | None = None


class StockRequestListOut(BaseModel):
    """Paginated stock request list."""

    items: list[StockRequestOut]
    total: int
    page: int
    page_size: int
