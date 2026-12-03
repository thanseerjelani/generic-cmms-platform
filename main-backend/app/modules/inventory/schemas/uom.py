"""Pydantic schemas for Parts Inventory Units of Measure reference data."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.modules.inventory.enums import DEFAULT_WEIGHT_UNIT_CODE


class UnitOfMeasureOut(BaseModel):
    """Unit of Measure API representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    decimal_precision: int
    unit_type: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class UnitOfMeasureListResponse(BaseModel):
    """Units of Measure reference listing response."""

    items: list[UnitOfMeasureOut]
    total: int
    default_weight_unit_code: str = DEFAULT_WEIGHT_UNIT_CODE
