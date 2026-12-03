"""Pydantic schema for the lightweight Parts Inventory Summary API (Stage I-5)."""

from __future__ import annotations

from pydantic import BaseModel


class InventorySummaryOut(BaseModel):
    """Organization-scoped Parts Inventory operational summary counts."""

    total_materials: int
    active_materials: int
    inactive_materials: int
    critical_materials: int
    hazardous_materials: int
    total_categories: int
    active_categories: int
    inactive_categories: int
    out_of_stock_materials: int
    low_stock_materials: int
    below_minimum_materials: int
    over_maximum_materials: int
    healthy_materials: int
