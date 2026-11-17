"""Pydantic schemas for File Objects and Attachment metadata."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class FileObjectOut(BaseModel):
    """File metadata DTO (excludes binary payload)."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    uploaded_by_user_id: UUID | None = None
    created_at: datetime


class FileContentOut(BaseModel):
    """DTO with file metadata and binary content."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    binary_data: bytes

