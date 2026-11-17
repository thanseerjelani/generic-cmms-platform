"""Pydantic schemas for Location Types and Transition Matrix."""

from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class LocationTypeOut(BaseModel):
    """Location type output DTO."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str | None = None
    is_root_type: bool
    is_site_level: bool
    is_active: bool
    sort_order: int
    allowed_child_type_ids: list[UUID] = []


class LocationTypeCreateRequest(BaseModel):
    """Payload to create a new location type."""

    code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=1, max_length=100)
    description: str | None = None
    is_root_type: bool = False
    is_site_level: bool = False
    is_active: bool = True
    sort_order: int = 0


class LocationTypeUpdateRequest(BaseModel):
    """Payload to update mutable fields of a location type."""

    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = None
    is_root_type: bool | None = None
    is_site_level: bool | None = None
    is_active: bool | None = None
    sort_order: int | None = None


class TransitionPair(BaseModel):
    """Allowed parent-child type transition pair."""

    model_config = ConfigDict(from_attributes=True)

    parent_type_id: UUID
    child_type_id: UUID


class TransitionMatrixUpdateRequest(BaseModel):
    """Payload to replace the active transition matrix."""

    transitions: list[TransitionPair]


class TransitionMatrixOut(BaseModel):
    """Complete transition matrix output DTO."""

    transitions: list[TransitionPair]
    types: list[LocationTypeOut]

