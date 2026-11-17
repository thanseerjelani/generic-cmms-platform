"""Pydantic schemas for Location bulk import (Milestone 9 Phase 4)."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ValidationIssue(BaseModel):
    """Structured validation error or warning for a specific imported row/field."""

    model_config = ConfigDict(extra="ignore")

    row_number: int = Field(
        ...,
        description=(
            "One-based source row number from the import file "
            "(header is row 1, data starts at row 2)."
        ),
    )
    location_code: str | None = Field(
        default=None,
        description="Location code specified in the row, if present.",
    )
    field_name: str | None = Field(
        default=None,
        description="Canonical field name where the validation issue occurred, if field-specific.",
    )
    error_code: str = Field(
        ...,
        description=(
            "Standardized error code "
            "(e.g. MISSING_REQUIRED_FIELD, CIRCULAR_REFERENCE, UNKNOWN_PARENT)."
        ),
    )
    message: str = Field(
        ...,
        description="Human-readable explanation of the validation failure.",
    )
    severity: Literal["ERROR", "WARNING"] = Field(
        default="ERROR",
        description="Severity level. ERROR blocks import; WARNING does not block unless specified.",
    )


class ImportDryRunResponse(BaseModel):
    """Response returned by the stateless dry-run validation endpoint."""

    model_config = ConfigDict(extra="ignore")

    original_filename: str = Field(
        ...,
        description="Name of the file submitted for validation.",
    )
    file_checksum: str = Field(
        ...,
        description="SHA-256 hexadecimal hash of the uploaded file bytes.",
    )
    source_format: Literal["csv", "xlsx"] = Field(
        ...,
        description="Detected format of the uploaded file.",
    )
    total_rows: int = Field(
        ...,
        description="Total data rows parsed from the file (excluding header and blank rows).",
    )
    total_valid_rows: int = Field(
        ...,
        description="Number of rows with zero validation errors.",
    )
    total_invalid_rows: int = Field(
        ...,
        description="Number of rows with at least one validation error.",
    )
    total_warnings: int = Field(
        ...,
        description="Total count of non-blocking warnings detected across all rows.",
    )
    can_commit: bool = Field(
        ...,
        description="True if total_invalid_rows == 0 and all business rules pass; False otherwise.",
    )
    validation_token: str | None = Field(
        default=None,
        description=(
            "Cryptographically signed HMAC-SHA256 token required for commit. "
            "Null if can_commit is false."
        ),
    )
    errors: list[ValidationIssue] = Field(
        default_factory=list,
        description="Complete list of row-level and file-level blocking errors.",
    )
    warnings: list[ValidationIssue] = Field(
        default_factory=list,
        description="Complete list of non-blocking warnings.",
    )
    execution_order: list[str] = Field(
        default_factory=list,
        description=(
            "Deterministic parent-first topological ordering of location codes "
            "when validation succeeds."
        ),
    )


class ImportCommitResponse(BaseModel):
    """Response returned upon successful atomic bulk location import commit."""

    model_config = ConfigDict(extra="ignore")

    import_batch_id: UUID = Field(
        ...,
        description="Unique identifier for this bulk import execution batch.",
    )
    total_rows: int = Field(
        ...,
        description="Total data rows processed.",
    )
    created_locations: int = Field(
        ...,
        description="Total locations created and committed to the database.",
    )
    root_locations: int = Field(
        ...,
        description="Number of root locations created (parent_code was empty).",
    )
    child_locations: int = Field(
        ...,
        description="Number of child locations created.",
    )
    source_format: Literal["csv", "xlsx"] = Field(
        ...,
        description="Format of the committed file.",
    )
    file_checksum: str = Field(
        ...,
        description="SHA-256 hash of the committed file.",
    )
    audit_correlation_id: str = Field(
        ...,
        description=(
            "Correlation ID shared by all LOCATION_CREATED events and "
            "the LOCATION_IMPORT_COMMITTED event."
        ),
    )
