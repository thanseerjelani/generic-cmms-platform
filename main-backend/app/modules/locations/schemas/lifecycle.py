"""Pydantic schemas for Location Lifecycle operations and Location Summary."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class LocationDeactivateRequest(BaseModel):
    """Payload to deactivate an active location."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., description="Expected current version for optimistic concurrency")
    reason: str | None = Field(
        None,
        max_length=500,
        description="Optional reason for deactivating this location",
    )


class LocationReactivateRequest(BaseModel):
    """Payload to reactivate an inactive location."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., description="Expected current version for optimistic concurrency")


class LocationArchiveRequest(BaseModel):
    """Payload to archive an inactive location."""

    model_config = ConfigDict(extra="forbid")

    version: int = Field(..., description="Expected current version for optimistic concurrency")
    reason: str | None = Field(
        None,
        max_length=500,
        description="Optional reason for archiving this location",
    )


class LocationSummaryReportOut(BaseModel):
    """Comprehensive summary metrics for a location."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    location_code: str
    name: str
    location_type_id: UUID
    type_code: str
    type_name: str
    status: str
    direct_children_count: int
    active_children_count: int
    inactive_children_count: int
    archived_children_count: int
    recursive_descendants_count: int
    primary_teams_count: int
    supporting_teams_count: int
    attachments_count: int
    resolved_site_id: UUID | None = None
    resolved_site_code: str | None = None
    resolved_site_name: str | None = None
    timezone: str
    version: int
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None = None

