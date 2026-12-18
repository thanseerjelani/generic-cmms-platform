"""SQLAlchemy models for the Parts Inventory module."""

from __future__ import annotations

from app.modules.inventory.models.inventory_transaction import InventoryTransaction
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.material_category import MaterialCategory
from app.modules.inventory.models.material_compatible_asset import MaterialCompatibleAsset
from app.modules.inventory.models.material_document import MaterialDocument
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.stock_request import StockRequest
from app.modules.inventory.models.tool_issue import ToolIssue, ToolIssueAttachment
from app.modules.inventory.models.unit_of_measure import UnitOfMeasure

__all__ = [
    "InventoryTransaction",
    "Material",
    "MaterialCategory",
    "MaterialCompatibleAsset",
    "MaterialDocument",
    "StockBalance",
    "StockPolicy",
    "StockRequest",
    "ToolIssue",
    "ToolIssueAttachment",
    "UnitOfMeasure",
]
