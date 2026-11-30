"""Pydantic schemas for Asset Document Attachments."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AssetAttachmentOut(BaseModel):
    """Output representation of an asset document attachment."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    asset_id: UUID
    file_object_id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    category: str
    caption: str | None = None
    sort_order: int
    uploaded_by_user_id: UUID | None = None
    uploaded_by_name: str | None = None
    created_at: datetime


class AttachExistingFileRequest(BaseModel):
    """Request payload to link an existing file object to an asset."""

    file_object_id: UUID
    category: str = Field(default="DOCUMENT", max_length=50)
    caption: str | None = Field(default=None, max_length=500)
    sort_order: int = Field(default=0, ge=0)


class AvailableFileOut(BaseModel):
    """Summary of an existing file object available for attachment."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    uploaded_by_name: str | None = None
    created_at: datetime
