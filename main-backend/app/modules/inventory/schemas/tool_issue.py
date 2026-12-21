"""Pydantic schemas for technician tool issue reports."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ToolIssueAttachmentOut(BaseModel):
    """Attachment metadata for a tool issue (binary stored as file_object blob)."""

    id: UUID
    file_object_id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int


class ToolIssueOut(BaseModel):
    """Tool issue projection for technician and admin Tools Issues tabs."""

    id: UUID
    organization_id: UUID
    stock_request_id: UUID
    material_id: UUID
    material_code: str
    material_name: str
    quantity: Decimal
    category: str
    custom_category: str | None = None
    category_label: str
    description: str | None = None
    status: Literal["PENDING", "ACCEPTED", "REJECTED"]
    reported_by_user_id: UUID
    reported_by_name: str
    reviewed_by_user_id: UUID | None = None
    reviewed_by_name: str | None = None
    review_note: str | None = None
    created_at: datetime
    reviewed_at: datetime | None = None
    attachments: list[ToolIssueAttachmentOut] = Field(default_factory=list)


class ToolIssueListOut(BaseModel):
    """Paginated tool issue list."""

    items: list[ToolIssueOut]
    total: int
    page: int
    page_size: int


class ToolIssueReview(BaseModel):
    """Admin note when accepting or rejecting a tool issue."""

    model_config = ConfigDict(extra="forbid")

    review_note: str | None = None

    @field_validator("review_note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None
