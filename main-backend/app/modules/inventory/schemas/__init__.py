"""Pydantic schemas for the Parts Inventory module."""

from __future__ import annotations

from app.modules.inventory.schemas.category import (
    MaterialCategoryCreateRequest,
    MaterialCategoryListResponse,
    MaterialCategoryOut,
    MaterialCategoryUpdateRequest,
)
from app.modules.inventory.schemas.export_import import (
    AvailableInventoryFileOut,
    BulkMaterialCommitResponse,
    BulkMaterialCreatedItem,
    BulkMaterialRowResult,
    BulkMaterialValidationResponse,
    MaterialHistoryEntryOut,
    MaterialHistoryListResponse,
)
from app.modules.inventory.schemas.material import (
    MaterialCategorySummary,
    MaterialCreateRequest,
    MaterialDetailOut,
    MaterialListItemOut,
    MaterialListResponse,
    MaterialStockOut,
    MaterialUpdateRequest,
    StockBalanceOut,
    StockPolicyOut,
    UomSummary,
)
from app.modules.inventory.schemas.relationships import (
    CompatibleAssetLinkRequest,
    MaterialAttachExistingDocumentRequest,
    MaterialCompatibleAssetListResponse,
    MaterialCompatibleAssetOut,
    MaterialDocumentListResponse,
    MaterialDocumentOut,
    ReplaceCompatibleAssetsRequest,
)
from app.modules.inventory.schemas.stock_operations import (
    StockAdjustmentRequest,
    StockIssueRequest,
    StockOperationResponse,
    StockReceiptRequest,
    StockReturnRequest,
)
from app.modules.inventory.schemas.summary import InventorySummaryOut
from app.modules.inventory.schemas.transaction import (
    InventoryTransactionListResponse,
    InventoryTransactionOut,
)
from app.modules.inventory.schemas.uom import (
    UnitOfMeasureListResponse,
    UnitOfMeasureOut,
)

__all__ = [
    "AvailableInventoryFileOut",
    "BulkMaterialCommitResponse",
    "BulkMaterialCreatedItem",
    "BulkMaterialRowResult",
    "BulkMaterialValidationResponse",
    "CompatibleAssetLinkRequest",
    "InventorySummaryOut",
    "InventoryTransactionListResponse",
    "InventoryTransactionOut",
    "MaterialAttachExistingDocumentRequest",
    "MaterialCategoryCreateRequest",
    "MaterialCategoryListResponse",
    "MaterialCategoryOut",
    "MaterialCategorySummary",
    "MaterialCategoryUpdateRequest",
    "MaterialCompatibleAssetListResponse",
    "MaterialCompatibleAssetOut",
    "MaterialCreateRequest",
    "MaterialDetailOut",
    "MaterialDocumentListResponse",
    "MaterialDocumentOut",
    "MaterialHistoryEntryOut",
    "MaterialHistoryListResponse",
    "MaterialListItemOut",
    "MaterialListResponse",
    "MaterialStockOut",
    "MaterialUpdateRequest",
    "ReplaceCompatibleAssetsRequest",
    "StockAdjustmentRequest",
    "StockBalanceOut",
    "StockIssueRequest",
    "StockOperationResponse",
    "StockPolicyOut",
    "StockReceiptRequest",
    "StockReturnRequest",
    "UnitOfMeasureListResponse",
    "UnitOfMeasureOut",
    "UomSummary",
]
