"""Pydantic schemas for Parts Inventory Material Master, Global Stock Balance & Policies."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.validators import validate_name
from app.modules.inventory.enums import InventoryType, MaterialType, StockStatus
from app.modules.inventory.validators import validate_technical_specifications


def _clean_optional_text(value: str | None, *, max_length: int) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise ValueError(f"Value must not exceed {max_length} characters.")
    return cleaned


class MaterialCreateRequest(BaseModel):
    """Atomic Material + opening stock + optional stock policy creation payload.

    Uses ``extra="forbid"`` so client-submitted ``material_code``, ``on_hand_quantity``,
    ``reserved_quantity``, ``available_quantity``, cost, SAP, ABC, site/location,
    and Work Order fields are rejected with HTTP 422.
    """

    model_config = ConfigDict(extra="forbid")

    material_name: str
    description: str | None = None
    inventory_type: InventoryType = InventoryType.INTERNAL
    category_id: UUID
    material_type: MaterialType = MaterialType.SPARE_PART
    unit_of_measure_id: UUID | None = None
    weight: Decimal | None = Field(default=None, ge=Decimal("0"))
    weight_unit_id: UUID | None = None
    dimensions: str | None = None
    lead_time_days: int | None = Field(default=None, ge=0)
    minimum_order_quantity: Decimal | None = Field(default=None, gt=Decimal("0"))
    technical_specifications: dict[str, Any] | None = None
    is_critical: bool = False
    is_repairable: bool = False
    is_hazardous: bool = False
    is_active: bool = True

    # Opening stock (atomic RECEIPT if > 0; zero creates balance only, no receipt row)
    opening_stock_quantity: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))

    # Optional global stock policy thresholds
    minimum_quantity: Decimal | None = Field(default=None, ge=Decimal("0"))
    maximum_quantity: Decimal | None = Field(default=None, ge=Decimal("0"))
    reorder_point: Decimal | None = Field(default=None, ge=Decimal("0"))
    safety_stock: Decimal | None = Field(default=None, ge=Decimal("0"))

    @field_validator("material_name")
    @classmethod
    def validate_material_name(cls, v: str) -> str:
        return validate_name(v, max_length=100)

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=500)

    @field_validator("dimensions")
    @classmethod
    def validate_dimensions(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=100)

    @field_validator("technical_specifications")
    @classmethod
    def validate_tech_specs(
        cls, v: dict[str, Any] | None
    ) -> dict[str, str | int | float | bool | None] | None:
        return validate_technical_specifications(v)


class MaterialUpdateRequest(BaseModel):
    """Material descriptive, technical, classification, and stock-policy update payload.

    Strictly forbids ``material_code``, ``on_hand_quantity``, ``opening_stock_quantity``,
    and all excluded fields via ``extra="forbid"``.
    """

    model_config = ConfigDict(extra="forbid")

    material_name: str | None = None
    description: str | None = None
    inventory_type: InventoryType | None = None
    category_id: UUID | None = None
    material_type: MaterialType | None = None
    unit_of_measure_id: UUID | None = None
    weight: Decimal | None = Field(default=None, ge=Decimal("0"))
    weight_unit_id: UUID | None = None
    dimensions: str | None = None
    lead_time_days: int | None = Field(default=None, ge=0)
    minimum_order_quantity: Decimal | None = Field(default=None, gt=Decimal("0"))
    technical_specifications: dict[str, Any] | None = None
    is_critical: bool | None = None
    is_repairable: bool | None = None
    is_hazardous: bool | None = None

    # Optional stock policy threshold updates
    minimum_quantity: Decimal | None = Field(default=None, ge=Decimal("0"))
    maximum_quantity: Decimal | None = Field(default=None, ge=Decimal("0"))
    reorder_point: Decimal | None = Field(default=None, ge=Decimal("0"))
    safety_stock: Decimal | None = Field(default=None, ge=Decimal("0"))

    @field_validator("material_name")
    @classmethod
    def validate_material_name_if_present(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return validate_name(v, max_length=100)

    @field_validator("description")
    @classmethod
    def validate_description_if_present(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=500)

    @field_validator("dimensions")
    @classmethod
    def validate_dimensions_if_present(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=100)

    @field_validator("technical_specifications")
    @classmethod
    def validate_tech_specs_if_present(
        cls, v: dict[str, Any] | None
    ) -> dict[str, str | int | float | bool | None] | None:
        return validate_technical_specifications(v)


class MaterialCategorySummary(BaseModel):
    """Embedded Material Category summary."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    is_active: bool


class UomSummary(BaseModel):
    """Embedded Unit of Measure summary."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    decimal_precision: int


class StockBalanceOut(BaseModel):
    """Single global stock balance projection for a Material."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    material_id: UUID
    on_hand_quantity: Decimal
    version: int
    created_at: datetime
    updated_at: datetime


class StockPolicyOut(BaseModel):
    """Global stock thresholds for a Material."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    material_id: UUID
    minimum_quantity: Decimal | None = None
    maximum_quantity: Decimal | None = None
    reorder_point: Decimal | None = None
    safety_stock: Decimal | None = None
    created_by_user_id: UUID | None = None
    updated_by_user_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class MaterialListItemOut(BaseModel):
    """Material catalogue list representation."""

    id: UUID
    organization_id: UUID
    material_code: str
    material_name: str
    inventory_type: InventoryType
    material_type: MaterialType
    category: MaterialCategorySummary
    unit_of_measure: UomSummary
    on_hand_quantity: Decimal
    minimum_quantity: Decimal | None = None
    maximum_quantity: Decimal | None = None
    reorder_point: Decimal | None = None
    safety_stock: Decimal | None = None
    stock_status: StockStatus
    is_critical: bool
    is_repairable: bool
    is_hazardous: bool
    is_active: bool
    created_at: datetime
    updated_at: datetime


class MaterialListResponse(BaseModel):
    """Paginated Material catalogue response."""

    items: list[MaterialListItemOut]
    total: int
    page: int
    page_size: int


class MaterialDetailOut(BaseModel):
    """Complete Material Master detail representation with global stock summary and policy."""

    id: UUID
    organization_id: UUID
    material_code: str
    material_name: str
    description: str | None = None
    inventory_type: InventoryType
    material_type: MaterialType
    category: MaterialCategorySummary
    unit_of_measure: UomSummary
    weight: Decimal | None = None
    weight_unit: UomSummary
    dimensions: str | None = None
    lead_time_days: int | None = None
    minimum_order_quantity: Decimal | None = None
    technical_specifications: dict[str, Any] | None = None
    is_critical: bool
    is_repairable: bool
    is_hazardous: bool
    is_active: bool
    on_hand_quantity: Decimal
    minimum_quantity: Decimal | None = None
    maximum_quantity: Decimal | None = None
    reorder_point: Decimal | None = None
    safety_stock: Decimal | None = None
    stock_status: StockStatus
    stock_balance: StockBalanceOut
    stock_policy: StockPolicyOut | None = None
    created_by_user_id: UUID | None = None
    updated_by_user_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class MaterialStockOut(BaseModel):
    """Dedicated global stock balance and policy view for a Material."""

    material_id: UUID
    material_code: str
    material_name: str
    unit_of_measure: UomSummary
    on_hand_quantity: Decimal
    minimum_quantity: Decimal | None = None
    maximum_quantity: Decimal | None = None
    reorder_point: Decimal | None = None
    safety_stock: Decimal | None = None
    stock_status: StockStatus
    stock_balance: StockBalanceOut
    stock_policy: StockPolicyOut | None = None
