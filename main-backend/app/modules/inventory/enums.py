"""Enumerations and reference constants for the Parts Inventory module.

Defines stable DB/API machine values and human-readable display labels for:
- InventoryType: INTERNAL, EXTERNAL (classification only; identical stock rules).
- MaterialType: SPARE_PART, TOOL, RAW_MATERIAL, CONSUMABLE, NON_CONSUMABLE,
  CHEMICAL, LUBRICANT, OTHER.
- TransactionType: RECEIPT, ISSUE, RETURN, ADJUSTMENT (standalone ledger types;
  no transfer, reservation, or Work Order consumption types).
- TransactionReasonCode: Standardized reason codes for inventory transactions.
- DEFAULT_UNIT_OF_MEASURE_CODE: Default Material UOM ('PCS').
- DEFAULT_WEIGHT_UNIT_CODE: Default Weight Unit ('KG').
"""

from __future__ import annotations

from enum import Enum

DEFAULT_UNIT_OF_MEASURE_CODE: str = "PCS"
DEFAULT_WEIGHT_UNIT_CODE: str = "KG"


class InventoryType(str, Enum):
    """Inventory classification of a Material.

    Classification only: both INTERNAL and EXTERNAL follow identical stock
    balance and transaction rules in Inventory V1.
    """

    INTERNAL = "INTERNAL"
    EXTERNAL = "EXTERNAL"

    @property
    def label(self) -> str:
        """Human-readable display label."""
        return _INVENTORY_TYPE_LABELS[self]


_INVENTORY_TYPE_LABELS: dict[InventoryType, str] = {
    InventoryType.INTERNAL: "Internal",
    InventoryType.EXTERNAL: "External",
}


class MaterialType(str, Enum):
    """Controlled list of Material types approved for Parts Inventory V1."""

    SPARE_PART = "SPARE_PART"
    TOOL = "TOOL"
    RAW_MATERIAL = "RAW_MATERIAL"
    CONSUMABLE = "CONSUMABLE"
    NON_CONSUMABLE = "NON_CONSUMABLE"
    CHEMICAL = "CHEMICAL"
    LUBRICANT = "LUBRICANT"
    OTHER = "OTHER"

    @property
    def label(self) -> str:
        """Human-readable display label."""
        return _MATERIAL_TYPE_LABELS[self]


_MATERIAL_TYPE_LABELS: dict[MaterialType, str] = {
    MaterialType.SPARE_PART: "Spare Part",
    MaterialType.TOOL: "Tool",
    MaterialType.RAW_MATERIAL: "Raw Material",
    MaterialType.CONSUMABLE: "Consumable",
    MaterialType.NON_CONSUMABLE: "Non-consumable",
    MaterialType.CHEMICAL: "Chemical",
    MaterialType.LUBRICANT: "Lubricant",
    MaterialType.OTHER: "Other",
}


class TransactionType(str, Enum):
    """Supported immutable inventory ledger transaction types."""

    RECEIPT = "RECEIPT"
    ISSUE = "ISSUE"
    RETURN = "RETURN"
    ADJUSTMENT = "ADJUSTMENT"

    @property
    def label(self) -> str:
        """Human-readable display label."""
        return _TRANSACTION_TYPE_LABELS[self]


_TRANSACTION_TYPE_LABELS: dict[TransactionType, str] = {
    TransactionType.RECEIPT: "Receipt",
    TransactionType.ISSUE: "Issue",
    TransactionType.RETURN: "Return",
    TransactionType.ADJUSTMENT: "Adjustment",
}


class TransactionReasonCode(str, Enum):
    """Controlled reason codes for inventory ledger entries."""

    OPENING_BALANCE = "OPENING_BALANCE"
    RECEIPT = "RECEIPT"
    ISSUE = "ISSUE"
    RETURN = "RETURN"
    ADJUSTMENT = "ADJUSTMENT"


class AdjustmentDirection(str, Enum):
    """Explicit direction for audited stock adjustments."""

    INCREASE = "INCREASE"
    DECREASE = "DECREASE"

    @property
    def label(self) -> str:
        """Human-readable display label."""
        return _ADJUSTMENT_DIRECTION_LABELS[self]


_ADJUSTMENT_DIRECTION_LABELS: dict[AdjustmentDirection, str] = {
    AdjustmentDirection.INCREASE: "Increase",
    AdjustmentDirection.DECREASE: "Decrease",
}


class StockStatus(str, Enum):
    """Derived global stock status evaluated from on-hand quantity and optional policy."""

    OUT_OF_STOCK = "OUT_OF_STOCK"
    BELOW_MINIMUM = "BELOW_MINIMUM"
    LOW_STOCK = "LOW_STOCK"
    HEALTHY = "HEALTHY"
    OVER_MAXIMUM = "OVER_MAXIMUM"

    @property
    def label(self) -> str:
        """Human-readable display label."""
        return _STOCK_STATUS_LABELS[self]


_STOCK_STATUS_LABELS: dict[StockStatus, str] = {
    StockStatus.OUT_OF_STOCK: "Out of Stock",
    StockStatus.BELOW_MINIMUM: "Below Minimum",
    StockStatus.LOW_STOCK: "Low Stock",
    StockStatus.HEALTHY: "Healthy",
    StockStatus.OVER_MAXIMUM: "Over Maximum",
}
