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

from pydantic import BaseModel, ConfigDict, Field

from app.events.schemas import EventEnvelope
from app.modules.inventory.enums import StockStatus

INVENTORY_STOCK_STATUS_CHANGED_EVENT = "inventory.stock_status.changed.v1"
INVENTORY_STOCK_REQUEST_CREATED_EVENT = "inventory.stock_request.created.v1"
INVENTORY_STOCK_REQUEST_APPROVED_EVENT = "inventory.stock_request.approved.v1"
INVENTORY_STOCK_REQUEST_REJECTED_EVENT = "inventory.stock_request.rejected.v1"
INVENTORY_STOCK_REQUEST_RETURNED_EVENT = "inventory.stock_request.returned.v1"
INVENTORY_STOCK_REQUEST_COLLECTED_EVENT = "inventory.stock_request.collected.v1"
INVENTORY_TOOL_ISSUE_REPORTED_EVENT = "inventory.tool_issue.reported.v1"
INVENTORY_TOOL_ISSUE_ACCEPTED_EVENT = "inventory.tool_issue.accepted.v1"
INVENTORY_TOOL_ISSUE_REJECTED_EVENT = "inventory.tool_issue.rejected.v1"

INVENTORY_LIFECYCLE_EVENTS: frozenset[str] = frozenset(
    {
        INVENTORY_STOCK_REQUEST_APPROVED_EVENT,
        INVENTORY_STOCK_REQUEST_REJECTED_EVENT,
        INVENTORY_STOCK_REQUEST_RETURNED_EVENT,
        INVENTORY_STOCK_REQUEST_COLLECTED_EVENT,
        INVENTORY_TOOL_ISSUE_REPORTED_EVENT,
        INVENTORY_TOOL_ISSUE_ACCEPTED_EVENT,
        INVENTORY_TOOL_ISSUE_REJECTED_EVENT,
    }
)


class InventoryStockRequestCreatedV1Payload(BaseModel):
    """Payload emitted when a technician submits an inventory material request."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    stock_request_id: UUID
    material_id: UUID
    material_code: str
    material_name: str
    quantity: str
    purpose_of_use: str | None = None
    requested_by_user_id: UUID
    requested_by_name: str
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    occurred_at: datetime


class InventoryLifecycleNotificationV1Payload(BaseModel):
    """Shared payload for inventory request, return, collection, and tool-issue notices."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    organization_id: UUID
    stock_request_id: UUID
    tool_issue_id: UUID | None = None
    material_id: UUID
    material_code: str
    material_name: str
    quantity: str
    actor_user_id: UUID
    actor_name: str
    technician_user_id: UUID
    technician_name: str
    note: str | None = None
    category_label: str | None = None
    recipient_user_ids: list[UUID] = Field(default_factory=list)
    occurred_at: datetime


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


def _quantity_str(value: Decimal) -> str:
    """Render quantities without trailing zeros for notification text."""
    normalized = value.normalize()
    text = format(normalized, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def build_stock_request_created_envelope(
    *,
    organization_id: UUID,
    stock_request_id: UUID,
    material_id: UUID,
    material_code: str,
    material_name: str,
    quantity: Decimal,
    purpose_of_use: str | None,
    requested_by_user_id: UUID,
    requested_by_name: str,
    recipient_user_ids: list[UUID],
    occurred_at: datetime,
) -> EventEnvelope[InventoryStockRequestCreatedV1Payload]:
    """Construct a standardized EventEnvelope for a new technician inventory request."""
    payload = InventoryStockRequestCreatedV1Payload(
        organization_id=organization_id,
        stock_request_id=stock_request_id,
        material_id=material_id,
        material_code=material_code,
        material_name=material_name,
        quantity=str(quantity),
        purpose_of_use=purpose_of_use,
        requested_by_user_id=requested_by_user_id,
        requested_by_name=requested_by_name,
        recipient_user_ids=recipient_user_ids,
        occurred_at=occurred_at,
    )
    return EventEnvelope[InventoryStockRequestCreatedV1Payload](
        event_type=INVENTORY_STOCK_REQUEST_CREATED_EVENT,
        event_version=1,
        occurred_at=occurred_at,
        aggregate_type="stock_request",
        aggregate_id=str(stock_request_id),
        organization_id=organization_id,
        payload=payload,
    )


def build_inventory_lifecycle_envelope(
    *,
    event_type: str,
    organization_id: UUID,
    stock_request_id: UUID,
    material_id: UUID,
    material_code: str,
    material_name: str,
    quantity: Decimal,
    actor_user_id: UUID,
    actor_name: str,
    technician_user_id: UUID,
    technician_name: str,
    recipient_user_ids: list[UUID],
    occurred_at: datetime,
    tool_issue_id: UUID | None = None,
    note: str | None = None,
    category_label: str | None = None,
) -> EventEnvelope[InventoryLifecycleNotificationV1Payload]:
    """Construct a lifecycle notification envelope for inventory request activity."""
    if event_type not in INVENTORY_LIFECYCLE_EVENTS:
        raise ValueError(f"Unsupported inventory lifecycle event: {event_type}")
    payload = InventoryLifecycleNotificationV1Payload(
        organization_id=organization_id,
        stock_request_id=stock_request_id,
        tool_issue_id=tool_issue_id,
        material_id=material_id,
        material_code=material_code,
        material_name=material_name,
        quantity=_quantity_str(quantity),
        actor_user_id=actor_user_id,
        actor_name=actor_name,
        technician_user_id=technician_user_id,
        technician_name=technician_name,
        note=note,
        category_label=category_label,
        recipient_user_ids=recipient_user_ids,
        occurred_at=occurred_at,
    )
    aggregate_type = "tool_issue" if tool_issue_id is not None else "stock_request"
    aggregate_id = str(tool_issue_id or stock_request_id)
    return EventEnvelope[InventoryLifecycleNotificationV1Payload](
        event_type=event_type,
        event_version=1,
        occurred_at=occurred_at,
        aggregate_type=aggregate_type,
        aggregate_id=aggregate_id,
        organization_id=organization_id,
        payload=payload,
    )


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
