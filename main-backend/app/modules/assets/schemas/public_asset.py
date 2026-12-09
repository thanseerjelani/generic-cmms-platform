"""Public (unauthenticated) Asset QR scan schemas — basic identity only."""

from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, ConfigDict


class PublicAssetLocationSummary(BaseModel):
    """Minimal location shown on the public scan page."""

    model_config = ConfigDict(from_attributes=True)

    location_code: str
    name: str


class PublicAssetCategorySummary(BaseModel):
    """Minimal category shown on the public scan page."""

    model_config = ConfigDict(from_attributes=True)

    name: str


class PublicAssetOut(BaseModel):
    """Safe public projection of an asset for QR scan landing pages.

    Intentionally omits organization internals, audit fields, and maintenance
    history. Full detail and actions require authentication.
    """

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    asset_code: str
    name: str
    description: str | None = None
    status: str
    asset_level: str
    criticality_rating: str | None = None
    manufacturer: str | None = None
    model: str | None = None
    serial_number: str | None = None
    category: PublicAssetCategorySummary | None = None
    location: PublicAssetLocationSummary | None = None
    scan_url: str
