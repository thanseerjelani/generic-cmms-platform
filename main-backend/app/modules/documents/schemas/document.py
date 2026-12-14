"""Pydantic schemas for Document Management."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class DocumentAssetRef(BaseModel):
    """Compact asset reference linked to a document."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    asset_code: str
    name: str


class DocumentCreate(BaseModel):
    """Schema for creating a new document."""

    title: str = Field(..., min_length=1, max_length=255, description="Document title")
    description: str | None = Field(None, description="Document description")
    category: str = Field(default="GENERAL", description="Document category")
    document_type: str | None = Field(
        default=None, max_length=30, description="Detected document type"
    )
    tags: list[str] | None = Field(default=None, description="List of tags")
    related_asset_ids: list[UUID] | None = Field(default=None, description="Related asset UUIDs")
    assigned_user_id: UUID | None = Field(default=None, description="Assigned team member UUID")
    vendor_id: UUID | None = Field(default=None, description="Related vendor UUID")


class DocumentUpdate(BaseModel):
    """Schema for updating an existing document."""

    title: str | None = Field(None, min_length=1, max_length=255, description="Document title")
    description: str | None = Field(None, description="Document description")
    category: str | None = Field(None, description="Document category")
    tags: list[str] | None = Field(None, description="List of tags")
    related_asset_ids: list[UUID] | None = Field(
        default=None,
        description="Replace related asset UUIDs when provided",
    )
    assigned_user_id: UUID | None = Field(
        default=None,
        description="Assigned team member UUID",
    )
    clear_assigned_user: bool = Field(
        default=False,
        description="Explicitly clear assigned team member",
    )
    vendor_id: UUID | None = Field(default=None, description="Related vendor UUID")


class DocumentOut(BaseModel):
    """Schema for document output."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    file_object_id: UUID
    title: str
    description: str | None
    category: str
    document_type: str
    tags: list[str]
    uploaded_by: UUID | None
    uploaded_by_name: str | None = None
    assigned_user_id: UUID | None = None
    assigned_user_name: str | None = None
    vendor_id: UUID | None = None
    vendor_name: str | None = None
    related_assets: list[DocumentAssetRef] = Field(default_factory=list)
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


class DocumentSummaryOut(BaseModel):
    """Schema for aggregated document KPI summary counts."""

    total_documents: int
    asset_specific_count: int
    team_specific_count: int
    vendor_specific_count: int
    total_storage_bytes: int
