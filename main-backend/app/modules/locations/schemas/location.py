"""Pydantic schemas for Locations, Tree Hierarchy, Teams, and Attachments."""

from __future__ import annotations

import zoneinfo
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.exceptions import ValidationError


def validate_iana_timezone(v: str | None) -> str | None:
    """Validate that a timezone string is a valid IANA timezone identifier."""
    if v is None:
        return None
    stripped = v.strip()
    if not stripped:
        return None
    if stripped not in zoneinfo.available_timezones():
        raise ValidationError(f"Invalid IANA timezone '{stripped}'.")
    return stripped


# ── Request Payloads ──────────────────────────────────────────────────────────


class LocationCreateRequest(BaseModel):
    """Payload to create a new location."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=160)
    location_type_id: UUID
    parent_location_id: UUID | None = None
    location_code: str | None = Field(None, max_length=40)
    description: str | None = None
    address: str | None = None
    timezone: str | None = None
    department_id: UUID | None = None
    barcode_value: str | None = Field(None, max_length=160)
    sort_order: int = 0

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValidationError("Location name cannot be blank.")
        return s

    @field_validator("timezone")
    @classmethod
    def validate_tz(cls, v: str | None) -> str | None:
        return validate_iana_timezone(v)


class LocationUpdateRequest(BaseModel):
    """Payload to update location metadata with optimistic concurrency."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., description="Expected current version for optimistic concurrency")
    name: str | None = Field(None, min_length=1, max_length=160)
    description: str | None = None
    address: str | None = None
    timezone: str | None = None
    department_id: UUID | None = None
    barcode_value: str | None = Field(None, max_length=160)
    sort_order: int | None = None
    location_code: str | None = Field(None, max_length=40)

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        s = v.strip()
        if not s:
            raise ValidationError("Location name cannot be blank.")
        return s

    @field_validator("timezone")
    @classmethod
    def validate_tz(cls, v: str | None) -> str | None:
        return validate_iana_timezone(v)


class LocationMoveRequest(BaseModel):
    """Payload to reparent a location or move it to root."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., description="Expected current version for optimistic concurrency")
    new_parent_location_id: UUID | None = Field(
        None, description="Target parent location ID, or None to move to root"
    )


class LocationTeamAssignRequest(BaseModel):
    """Payload to assign a team responsibility to a location."""

    model_config = ConfigDict(extra="forbid")

    team_id: UUID
    responsibility_type: Literal["PRIMARY", "SUPPORTING"] = "SUPPORTING"


# ── Response DTOs ─────────────────────────────────────────────────────────────


class BreadcrumbItem(BaseModel):
    """Ancestor entry in breadcrumb trail from root down to location."""

    id: UUID
    location_code: str
    name: str
    type_code: str


class LocationTeamAssignmentOut(BaseModel):
    """Team responsibility assignment details."""

    team_id: UUID
    team_code: str
    team_name: str
    responsibility_type: str


class LocationAttachmentOut(BaseModel):
    """Location document attachment metadata."""

    id: UUID
    location_id: UUID
    file_object_id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    category: str
    caption: str | None
    sort_order: int
    created_at: datetime


class LocationSummaryOut(BaseModel):
    """Compact location summary for lists and child queries."""

    id: UUID
    location_code: str
    name: str
    location_type_id: UUID
    type_code: str
    type_name: str
    parent_location_id: UUID | None
    status: str
    timezone: str | None
    sort_order: int
    version: int
    has_children: bool = False
    created_at: datetime
    updated_at: datetime


class LocationDetailOut(BaseModel):
    """Comprehensive location detail response."""

    id: UUID
    location_code: str
    name: str
    location_type_id: UUID
    type_code: str
    type_name: str
    parent_location_id: UUID | None
    status: str
    description: str | None
    address: str | None
    timezone: str | None
    department_id: UUID | None
    department_name: str | None
    barcode_value: str | None
    sort_order: int
    version: int
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None
    created_by_user_id: UUID | None
    updated_by_user_id: UUID | None

    # Calculated hierarchy properties
    breadcrumbs: list[BreadcrumbItem]
    resolved_site_id: UUID | None
    resolved_site_code: str | None
    resolved_site_name: str | None
    resolved_timezone: str | None

    # Associations
    teams: list[LocationTeamAssignmentOut] = []
    attachments: list[LocationAttachmentOut] = []


class LocationTreeNode(BaseModel):
    """Hierarchical tree node for tree view."""

    id: UUID
    location_code: str
    name: str
    location_type_id: UUID
    type_code: str
    type_name: str
    status: str
    sort_order: int
    has_children: bool = False
    children: list[LocationTreeNode] = []


class LocationListResponse(BaseModel):
    """Paginated list of locations."""

    items: list[LocationSummaryOut]
    total: int
    page: int
    page_size: int
    total_pages: int

