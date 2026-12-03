"""Pydantic schemas for Stage I-6 lightweight Material CSV Export, Bulk Import, and History."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class MaterialHistoryEntryOut(BaseModel):
    """Audit log entry associated with a Material."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    event_code: str
    actor_user_id: UUID | None = None
    actor_name: str | None = None
    target_type: str | None = None
    target_id: UUID | None = None
    occurred_at: datetime
    metadata: dict[str, Any] = Field(default_factory=dict)


class MaterialHistoryListResponse(BaseModel):
    """Paginated Material audit history response."""

    items: list[MaterialHistoryEntryOut]
    total: int
    page: int
    page_size: int


class AvailableInventoryFileOut(BaseModel):
    """Summary of an existing org-scoped core.file_objects row available to attach."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    uploaded_by_name: str | None = None
    created_at: datetime


class BulkMaterialRowResult(BaseModel):
    """Dry-run validation result for a single CSV row."""

    row_number: int
    material_name: str | None = None
    category_name: str | None = None
    unit_code: str | None = None
    opening_stock_quantity: str | None = None
    is_valid: bool
    errors: list[str] = Field(default_factory=list)


class BulkMaterialValidationResponse(BaseModel):
    """Dry-run validation summary for bulk Material CSV upload."""

    total_rows: int
    valid_rows: int
    invalid_rows: int
    can_commit: bool
    file_errors: list[str] = Field(default_factory=list)
    rows: list[BulkMaterialRowResult] = Field(default_factory=list)


class BulkMaterialCreatedItem(BaseModel):
    """Created Material summary returned after an atomic bulk CSV commit."""

    id: UUID
    material_code: str
    material_name: str
    opening_stock_quantity: str


class BulkMaterialCommitResponse(BaseModel):
    """All-or-nothing bulk CSV import commit result."""

    imported_count: int
    created_materials: list[BulkMaterialCreatedItem] = Field(default_factory=list)
