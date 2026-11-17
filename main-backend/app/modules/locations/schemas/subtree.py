"""Pydantic schemas for Location Subtree Lifecycle operations (dry-run and execution)."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class SubtreeBlockerOut(BaseModel):
    """Represents a blocking condition on a location within a subtree."""

    model_config = ConfigDict(from_attributes=True)

    location_id: UUID
    location_code: str
    blocker_code: str
    message: str
    category: str = Field(
        ..., description="Category of blocker, e.g. DEPENDENCY or STATUS_INVARIANT"
    )
    metadata: dict[str, Any] = Field(default_factory=dict)


class SubtreeNodePreviewOut(BaseModel):
    """Preview of an individual node in the discovered subtree."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    location_code: str
    name: str
    location_type_code: str
    parent_location_id: UUID | None
    depth: int
    current_status: str
    proposed_status: str
    will_change: bool
    current_version: int
    blockers: list[SubtreeBlockerOut] = Field(default_factory=list)


class SubtreeDryRunOut(BaseModel):
    """Complete response for subtree lifecycle dry-run preview."""

    model_config = ConfigDict(from_attributes=True)

    root_location_id: UUID
    root_location_code: str
    root_location_name: str
    operation_type: str  # "DEACTIVATE_SUBTREE" | "ARCHIVE_SUBTREE"
    current_root_status: str
    current_root_version: int
    snapshot_hash: str
    generated_at: datetime
    total_nodes_discovered: int
    total_nodes_to_change: int
    total_nodes_unchanged: int
    total_blockers: int
    can_execute: bool
    nodes: list[SubtreeNodePreviewOut]
    blockers: list[SubtreeBlockerOut]


class SubtreeExecuteRequest(BaseModel):
    """Request payload to execute a verified subtree lifecycle transition."""

    model_config = ConfigDict(extra="forbid")

    expected_root_version: int = Field(
        ..., ge=1, description="Expected current version of the subtree root"
    )
    snapshot_hash: str = Field(
        ...,
        min_length=64,
        max_length=64,
        pattern=r"^[0-9a-f]{64}$",
        description="Deterministic SHA-256 snapshot hash from dry-run",
    )
    confirm: bool = Field(
        ..., description="Explicit user confirmation for bulk execution (must be true)"
    )
    reason: str | None = Field(
        None, max_length=500, description="Optional audit reason for bulk transition"
    )


class SubtreeExecuteOut(BaseModel):
    """Response returned upon successful atomic subtree execution."""

    model_config = ConfigDict(from_attributes=True)

    operation_id: UUID
    root_location_id: UUID
    operation_type: str
    total_nodes_discovered: int
    locations_changed: int
    locations_unchanged: int
    final_root_status: str
    executed_at: datetime
    affected_location_ids: list[UUID]
    audit_event_count: int
