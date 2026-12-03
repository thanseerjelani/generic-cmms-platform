"""Pydantic schemas for Document Management."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class DocumentCreate(BaseModel):
    """Schema for creating a new document."""

    title: str = Field(..., min_length=1, max_length=255, description="Document title")
    description: str | None = Field(None, description="Document description")
    category: str = Field(default="GENERAL", description="Document category")
    tags: list[str] | None = Field(default=None, description="List of tags")


class DocumentUpdate(BaseModel):
    """Schema for updating an existing document."""

    title: str | None = Field(None, min_length=1, max_length=255, description="Document title")
    description: str | None = Field(None, description="Document description")
    category: str | None = Field(None, description="Document category")
    tags: list[str] | None = Field(None, description="List of tags")


class DocumentOut(BaseModel):
    """Schema for document output."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    file_object_id: UUID
    title: str
    description: str | None
    category: str
    tags: list[str] | None
    uploaded_by: UUID | None
    created_at: datetime
    updated_at: datetime

    # Nested file object info
    file_name: str
    content_type: str
    file_size_bytes: int


class DocumentListOut(BaseModel):
    """Schema for document list output with pagination."""

    items: list[DocumentOut]
    total: int
    page: int
    page_size: int
