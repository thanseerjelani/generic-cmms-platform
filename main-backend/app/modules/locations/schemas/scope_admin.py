"""Pydantic schemas for Location Scope Administration."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class AssignedScopeRootOut(BaseModel):
    """Assigned location scope root representation."""

    model_config = ConfigDict(from_attributes=True)

    location_id: UUID
    location_code: str
    location_name: str
    location_type: str
    status: str


class UserLocationScopesOut(BaseModel):
    """Response schema for inspecting user location access scopes."""

    model_config = ConfigDict(from_attributes=True)

    user_id: UUID
    scope_mode: Literal["GLOBAL", "RESTRICTED"]
    scopes: list[AssignedScopeRootOut]
    scope_count: int


class UserLocationScopesReplaceRequest(BaseModel):
    """Payload to atomically replace user location access scope configuration."""

    model_config = ConfigDict(extra="forbid")

    scope_mode: Literal["GLOBAL", "RESTRICTED"]
    location_ids: list[UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_scope_configuration(self) -> UserLocationScopesReplaceRequest:
        """Validate correlation between scope_mode and location_ids."""
        if self.scope_mode == "GLOBAL":
            if len(self.location_ids) > 0:
                raise ValueError("location_ids must be empty when scope_mode is GLOBAL")
        elif self.scope_mode == "RESTRICTED":
            if not self.location_ids:
                raise ValueError(
                    "location_ids must contain at least one location ID "
                    "when scope_mode is RESTRICTED"
                )

        # Enforce no duplicate location IDs
        if len(self.location_ids) != len(set(self.location_ids)):
            raise ValueError("Duplicate location IDs are not allowed in location_ids")

        return self
