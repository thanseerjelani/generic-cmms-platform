"""Pydantic schemas for Asset Master entity."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.validators import validate_name
from app.modules.assets.enums import AssetLevel, AssetStatus, CriticalityRating


class CategorySummary(BaseModel):
    """Minimal category details for asset responses."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    is_system_defined: bool = False


class LocationSummary(BaseModel):
    """Minimal location details for asset responses."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    location_code: str
    name: str


class DepartmentSummary(BaseModel):
    """Minimal department details for asset responses."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str


class ParentAssetSummary(BaseModel):
    """Summary of the parent asset in the hierarchy."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    asset_code: str
    name: str
    asset_level: str


class ChildAssetSummary(BaseModel):
    """Summary of a child asset in the hierarchy."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    asset_code: str
    name: str
    asset_level: str
    status: str


class AssetCreateRequest(BaseModel):
    """Payload to create a new Asset Master record."""

    # Basic Information
    name: str = Field(..., max_length=180)
    description: str | None = None
    category_id: UUID | None = None
    asset_level: AssetLevel = AssetLevel.UNASSIGNED
    status: AssetStatus = AssetStatus.ACTIVE
    technical_specifications: str | None = None

    # Equipment Details
    manufacturer: str | None = Field(None, max_length=120)
    model: str | None = Field(None, max_length=120)
    serial_number: str | None = Field(None, max_length=120)
    year_of_manufacture: int | None = Field(None, ge=1900, le=2100)
    criticality_rating: CriticalityRating | None = None

    # Dates and Timeline
    installation_date: date | None = None
    commissioning_date: date | None = None
    last_maintenance_date: date | None = None
    next_maintenance_date: date | None = None

    # Maintenance Information
    maintenance_type: str | None = Field(None, max_length=50)

    # Performance Metrics
    planned_production_time_hours: Decimal | None = Field(None, ge=0)
    ideal_cycle_time_minutes: Decimal | None = Field(None, ge=0)
    design_capacity: Decimal | None = Field(None, ge=0)
    capacity_unit: str | None = Field(None, max_length=40)

    # Relationships
    parent_asset_id: UUID | None = None
    location_id: UUID | None = None
    department_id: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_asset_name(cls, v: str) -> str:
        return validate_name(v, max_length=180)

    @field_validator(
        "description",
        "technical_specifications",
        "manufacturer",
        "model",
        "serial_number",
        "maintenance_type",
        "capacity_unit",
    )
    @classmethod
    def strip_optional_text(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_capacity_unit_if_design_capacity(self) -> AssetCreateRequest:
        if self.design_capacity is not None and not self.capacity_unit:
            raise ValueError("capacity_unit is required when design_capacity is provided.")
        return self


class AssetUpdateRequest(BaseModel):
    """Payload to partially update an existing Asset Master record."""

    name: str | None = Field(None, max_length=180)
    description: str | None = None
    category_id: UUID | None = None
    asset_level: AssetLevel | None = None
    technical_specifications: str | None = None

    manufacturer: str | None = Field(None, max_length=120)
    model: str | None = Field(None, max_length=120)
    serial_number: str | None = Field(None, max_length=120)
    year_of_manufacture: int | None = Field(None, ge=1900, le=2100)
    criticality_rating: CriticalityRating | None = None

    installation_date: date | None = None
    commissioning_date: date | None = None
    last_maintenance_date: date | None = None
    next_maintenance_date: date | None = None

    maintenance_type: str | None = Field(None, max_length=50)

    planned_production_time_hours: Decimal | None = Field(None, ge=0)
    ideal_cycle_time_minutes: Decimal | None = Field(None, ge=0)
    design_capacity: Decimal | None = Field(None, ge=0)
    capacity_unit: str | None = Field(None, max_length=40)

    department_id: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name_if_present(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return validate_name(v, max_length=180)

    @field_validator(
        "description",
        "technical_specifications",
        "manufacturer",
        "model",
        "serial_number",
        "maintenance_type",
        "capacity_unit",
    )
    @classmethod
    def strip_optional_text(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class AssetStatusChangeRequest(BaseModel):
    """Payload to transition an asset's operational status."""

    new_status: AssetStatus
    reason: str | None = Field(None, max_length=500)


class AssetRelocateRequest(BaseModel):
    """Payload to relocate an asset to a new physical location or clear its location."""

    location_id: UUID | None = None


class AssetParentAssignRequest(BaseModel):
    """Payload to assign a parent asset in the hierarchy."""

    parent_asset_id: UUID


class AssetListOut(BaseModel):
    """Lightweight representation of an Asset for list and grid views."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    asset_code: str
    name: str
    category: CategorySummary | None = None
    asset_level: str
    status: str
    criticality_rating: str | None = None
    location: LocationSummary | None = None
    department: DepartmentSummary | None = None
    parent: ParentAssetSummary | None = None
    manufacturer: str | None = None
    model: str | None = None
    serial_number: str | None = None
    is_archived: bool
    created_at: datetime
    updated_at: datetime


class AssetDetailOut(BaseModel):
    """Detailed representation of an Asset for master view/edit pages."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    organization_id: UUID
    asset_code: str
    name: str
    description: str | None = None
    category: CategorySummary | None = None
    asset_level: str
    status: str
    technical_specifications: str | None = None

    # Equipment details
    manufacturer: str | None = None
    model: str | None = None
    serial_number: str | None = None
    year_of_manufacture: int | None = None
    criticality_rating: str | None = None

    # Dates and Timeline
    installation_date: date | None = None
    commissioning_date: date | None = None
    last_maintenance_date: date | None = None
    next_maintenance_date: date | None = None

    # Maintenance Information
    maintenance_type: str | None = None

    # Performance Metrics
    planned_production_time_hours: Decimal | None = None
    ideal_cycle_time_minutes: Decimal | None = None
    design_capacity: Decimal | None = None
    capacity_unit: str | None = None

    # Relationships
    parent: ParentAssetSummary | None = None
    location: LocationSummary | None = None
    department: DepartmentSummary | None = None
    children: list[ChildAssetSummary] = Field(default_factory=list)

    # Archival & Audit
    is_archived: bool
    archived_at: datetime | None = None
    created_by_user_id: UUID | None = None
    updated_by_user_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class PaginatedAssetListResponse(BaseModel):
    """Paginated collection of assets."""

    items: list[AssetListOut]
    total: int
    page: int
    page_size: int
    total_pages: int


class AssetSummaryOut(BaseModel):
    """Summary counts and metrics for the Asset Master cards."""

    total_assets: int
    active_assets: int
    inactive_assets: int
    under_maintenance_assets: int
    decommissioned_assets: int
    archived_assets: int
    unassigned_category_assets: int
    criticality_distribution: dict[str, int]
