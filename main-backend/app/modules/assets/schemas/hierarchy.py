"""Pydantic schemas for Asset Hierarchy."""

from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, ConfigDict


class AssetHierarchyNode(BaseModel):
    """Lightweight representation of an asset node within an ancestry or descendant tree."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    asset_code: str
    name: str
    asset_level: str
    status: str
    parent_asset_id: UUID | None = None
    location_id: UUID | None = None
    depth: int = 0
