"""Pydantic schemas for immutable Parts Inventory Transaction Ledger entries."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel

from app.modules.inventory.enums import AdjustmentDirection, TransactionType
from app.modules.inventory.schemas.material import UomSummary


class InventoryTransactionOut(BaseModel):
    """Immutable inventory transaction ledger entry representation."""

    id: UUID
    transaction_number: str
    organization_id: UUID
    material_id: UUID
    transaction_type: TransactionType
    adjustment_direction: AdjustmentDirection | None = None
    quantity: Decimal
    quantity_delta: Decimal
    balance_after: Decimal
    unit_of_measure: UomSummary
    reason_code: str
    reason_text: str | None = None
    reference_text: str | None = None
    idempotency_key: str | None = None
    created_by_user_id: UUID | None = None
    created_at: datetime


class InventoryTransactionListResponse(BaseModel):
    """Paginated immutable inventory transaction history response."""

    items: list[InventoryTransactionOut]
    total: int
    page: int
    page_size: int
