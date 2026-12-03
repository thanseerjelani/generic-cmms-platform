"""Minimal transactional outbox event contracts for Parts Inventory (Stage I-5).

Publishes ``inventory.stock_status.changed.v1`` to ``core.outbox_events`` ONLY when a
stock operation transitions a Material's derived ``StockStatus`` (entering or leaving
an alert condition such as ``OUT_OF_STOCK``, ``BELOW_MINIMUM``, ``LOW_STOCK``, or
``OVER_MAXIMUM``). Repeated operations that leave ``StockStatus`` unchanged, idempotent
replays, and read requests emit zero events.

Does not modify Notification Service, email templates, or RabbitMQ bindings in Stage I-5.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.events.schemas import EventEnvelope
from app.modules.inventory.enums import StockStatus

INVENTORY_STOCK_STATUS_CHANGED_EVENT = "inventory.stock_status.changed.v1"


class InventoryStockStatusChangedV1Payload(BaseModel):
    """Payload emitted when a stock operation changes a Material's derived stock status."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    material_id: UUID
    material_code: str
    material_name: str
    organization_id: UUID
    previous_status: StockStatus
    new_status: StockStatus
    on_hand_quantity: str
    unit_of_measure_code: str
    minimum_quantity: str | None = None
    maximum_quantity: str | None = None
    reorder_point: str | None = None
    safety_stock: str | None = None
    transaction_id: UUID
    transaction_number: str
    transaction_type: str
    actor_user_id: UUID
    occurred_at: datetime


def _decimal_str(value: Decimal | None) -> str | None:
    return str(value) if value is not None else None


def build_stock_status_changed_envelope(
    *,
    organization_id: UUID,
    material_id: UUID,
    material_code: str,
    material_name: str,
    previous_status: StockStatus,
    new_status: StockStatus,
    on_hand_quantity: Decimal,
    unit_of_measure_code: str,
    minimum_quantity: Decimal | None,
    maximum_quantity: Decimal | None,
    reorder_point: Decimal | None,
    safety_stock: Decimal | None,
    transaction_id: UUID,
    transaction_number: str,
    transaction_type: str,
    actor_user_id: UUID,
    occurred_at: datetime,
) -> EventEnvelope[InventoryStockStatusChangedV1Payload]:
    """Construct a standardized EventEnvelope for a stock-status threshold transition."""
    payload = InventoryStockStatusChangedV1Payload(
        material_id=material_id,
        material_code=material_code,
        material_name=material_name,
        organization_id=organization_id,
        previous_status=previous_status,
        new_status=new_status,
        on_hand_quantity=str(on_hand_quantity),
        unit_of_measure_code=unit_of_measure_code,
        minimum_quantity=_decimal_str(minimum_quantity),
        maximum_quantity=_decimal_str(maximum_quantity),
        reorder_point=_decimal_str(reorder_point),
        safety_stock=_decimal_str(safety_stock),
        transaction_id=transaction_id,
        transaction_number=transaction_number,
        transaction_type=transaction_type,
        actor_user_id=actor_user_id,
        occurred_at=occurred_at,
    )
    return EventEnvelope[InventoryStockStatusChangedV1Payload](
        event_type=INVENTORY_STOCK_STATUS_CHANGED_EVENT,
        event_version=1,
        occurred_at=occurred_at,
        aggregate_type="material",
        aggregate_id=str(material_id),
        organization_id=organization_id,
        payload=payload,
    )
