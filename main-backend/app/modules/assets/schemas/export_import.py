"""Pydantic schemas for Asset Export and Bulk Upload."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class AssetExportFormat(str, Enum):
    """Supported file formats for asset export."""

    CSV = "csv"
    XLSX = "xlsx"
    PDF = "pdf"


class AssetExportScope(str, Enum):
    """Scope of records to export."""

    SELECTED = "selected"
    ALL_MATCHING = "all_matching"
    CURRENT_PAGE = "current_page"


class AssetExportRequest(BaseModel):
    """Request payload for exporting asset records."""

    format: AssetExportFormat = AssetExportFormat.CSV
    scope: AssetExportScope = AssetExportScope.ALL_MATCHING
    asset_ids: list[UUID] | None = Field(
        None, description="Explicit asset IDs to export when scope is 'selected'"
    )

    # Filter parameters matching GET /api/v1/assets
    search: str | None = None
    status: str | None = None
    category_id: UUID | None = None
    is_category_unassigned: bool = False
    asset_level: str | None = None
    criticality_rating: str | None = None
    location_id: UUID | None = None
    include_descendant_locations: bool = True
    is_location_unassigned: bool = False
    department_id: UUID | None = None
    parent_asset_id: UUID | None = None
    manufacturer: str | None = None
    is_archived: bool | None = False
    include_archived: bool = False
    sort_by: str = "created_at"
    sort_desc: bool = True
    page: int = Field(1, ge=1)
    page_size: int = Field(50, ge=1, le=200)


class AssetImportIssue(BaseModel):
    """Diagnostic issue for an imported row."""

    field: str | None = None
    message: str
    code: str | None = None


class AssetImportRowDiagnostic(BaseModel):
    """Diagnostic assessment for a single imported row."""

    row_number: int
    status: str = Field(..., description="VALID, WARNING, or ERROR")
    asset_name: str | None = None
    data: dict[str, Any] = Field(default_factory=dict)
    errors: list[AssetImportIssue] = Field(default_factory=list)
    warnings: list[AssetImportIssue] = Field(default_factory=list)


class AssetImportValidationResponse(BaseModel):
    """Dry-run validation response for bulk asset import."""

    filename: str
    file_checksum: str
    source_format: str
    total_rows: int
    valid_rows: int
    warning_rows: int
    error_rows: int
    can_commit: bool
    validation_token: str | None = None
    expires_at: datetime | None = None
    rows: list[AssetImportRowDiagnostic] = Field(default_factory=list)


class AssetImportCommitRequest(BaseModel):
    """Payload to commit a validated bulk import."""

    validation_token: str = Field(..., min_length=1)


class AssetImportCommitResponse(BaseModel):
    """Result of committing a bulk asset import batch."""

    imported_count: int
    asset_codes: list[str] = Field(default_factory=list)
    audit_correlation_id: str
    already_committed: bool = False
    message: str = "Import successfully committed."
