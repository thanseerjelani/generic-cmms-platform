"""Focused unit tests for Stage I-5 StockStatus calculation, UOM precision, and exclusions."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4

from app.main import app
from app.modules.inventory.enums import StockStatus
from app.modules.inventory.events import (
    INVENTORY_STOCK_STATUS_CHANGED_EVENT,
    InventoryStockStatusChangedV1Payload,
    build_stock_status_changed_envelope,
)
from app.modules.inventory.schemas import (
    InventorySummaryOut,
    MaterialDetailOut,
    MaterialListItemOut,
    MaterialStockOut,
    StockOperationResponse,
)
from app.modules.inventory.services.stock_status_service import StockStatusService


def test_stock_status_all_states_and_deterministic_precedence() -> None:
    """Verify all 5 derived statuses and precedence when multiple thresholds overlap."""
    # 1. OUT_OF_STOCK beats all thresholds when on-hand == 0
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("0"),
            decimal_precision=0,
            minimum_quantity=Decimal("5"),
            maximum_quantity=Decimal("20"),
            reorder_point=Decimal("10"),
        )
        == StockStatus.OUT_OF_STOCK
    )

    # 2. OVER_MAXIMUM beats BELOW_MINIMUM / LOW_STOCK when on-hand > max
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("21"),
            decimal_precision=0,
            minimum_quantity=Decimal("5"),
            maximum_quantity=Decimal("20"),
            reorder_point=Decimal("25"),  # intentionally > max to prove precedence
        )
        == StockStatus.OVER_MAXIMUM
    )

    # Boundary: on-hand == max is NOT over maximum
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("20"),
            decimal_precision=0,
            minimum_quantity=Decimal("5"),
            maximum_quantity=Decimal("20"),
            reorder_point=Decimal("10"),
        )
        == StockStatus.HEALTHY
    )

    # 3. BELOW_MINIMUM beats LOW_STOCK when on-hand < min and <= reorder_point
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("4"),
            decimal_precision=0,
            minimum_quantity=Decimal("5"),
            maximum_quantity=Decimal("20"),
            reorder_point=Decimal("10"),
        )
        == StockStatus.BELOW_MINIMUM
    )

    # Boundary: on-hand == min is NOT below minimum; if <= reorder_point -> LOW_STOCK
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("5"),
            decimal_precision=0,
            minimum_quantity=Decimal("5"),
            maximum_quantity=Decimal("20"),
            reorder_point=Decimal("10"),
        )
        == StockStatus.LOW_STOCK
    )

    # 4. LOW_STOCK when on-hand == reorder_point (inclusive)
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("10"),
            decimal_precision=0,
            minimum_quantity=Decimal("5"),
            maximum_quantity=Decimal("20"),
            reorder_point=Decimal("10"),
        )
        == StockStatus.LOW_STOCK
    )

    # 5. HEALTHY when above reorder_point and <= max
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("11"),
            decimal_precision=0,
            minimum_quantity=Decimal("5"),
            maximum_quantity=Decimal("20"),
            reorder_point=Decimal("10"),
        )
        == StockStatus.HEALTHY
    )


def test_stock_status_without_stock_policy() -> None:
    """Materials without stock policies classify 0 as OUT_OF_STOCK and positive as HEALTHY."""
    assert (
        StockStatusService.evaluate_from_policy(
            on_hand_quantity=Decimal("0"),
            stock_policy=None,
            decimal_precision=0,
        )
        == StockStatus.OUT_OF_STOCK
    )
    assert (
        StockStatusService.evaluate_from_policy(
            on_hand_quantity=Decimal("1"),
            stock_policy=None,
            decimal_precision=0,
        )
        == StockStatus.HEALTHY
    )
    assert (
        StockStatusService.evaluate_from_policy(
            on_hand_quantity=Decimal("0.001"),
            stock_policy=None,
            decimal_precision=3,
        )
        == StockStatus.HEALTHY
    )


def test_stock_status_respects_uom_decimal_precision() -> None:
    """Verify threshold comparisons honor the Material's UOM decimal precision."""
    # At precision 3 (e.g., KG/LTR): 2.500 < 2.501 -> BELOW_MINIMUM
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("2.500"),
            decimal_precision=3,
            minimum_quantity=Decimal("2.501"),
        )
        == StockStatus.BELOW_MINIMUM
    )

    # At precision 3: 2.5004 rounds to 2.500 == min 2.500 -> HEALTHY (not below min)
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("2.5004"),
            decimal_precision=3,
            minimum_quantity=Decimal("2.500"),
            maximum_quantity=Decimal("10.000"),
        )
        == StockStatus.HEALTHY
    )

    # At precision 3: 10.001 > 10.000 -> OVER_MAXIMUM
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("10.001"),
            decimal_precision=3,
            maximum_quantity=Decimal("10.000"),
        )
        == StockStatus.OVER_MAXIMUM
    )

    # At precision 2 (e.g., MTR): 0.004 rounds to 0.00 -> OUT_OF_STOCK
    assert (
        StockStatusService.evaluate(
            on_hand_quantity=Decimal("0.004"),
            decimal_precision=2,
            minimum_quantity=Decimal("1.00"),
        )
        == StockStatus.OUT_OF_STOCK
    )


def test_stage_i5_outbox_envelope_and_strict_exclusions() -> None:
    """Verify event envelope contract and strict absence of prohibited fields/routes."""
    now = datetime.now(timezone.utc)
    mat_id = uuid4()
    org_id = uuid4()
    tx_id = uuid4()
    actor_id = uuid4()

    env = build_stock_status_changed_envelope(
        organization_id=org_id,
        material_id=mat_id,
        material_code="MAT-000001",
        material_name="Bearing",
        previous_status=StockStatus.HEALTHY,
        new_status=StockStatus.LOW_STOCK,
        on_hand_quantity=Decimal("5"),
        unit_of_measure_code="PCS",
        minimum_quantity=Decimal("2"),
        maximum_quantity=Decimal("20"),
        reorder_point=Decimal("5"),
        safety_stock=Decimal("1"),
        transaction_id=tx_id,
        transaction_number="INVTX-000001",
        transaction_type="ISSUE",
        actor_user_id=actor_id,
        occurred_at=now,
    )
    assert env.event_type == INVENTORY_STOCK_STATUS_CHANGED_EVENT
    assert env.aggregate_type == "material"
    assert env.aggregate_id == str(mat_id)
    assert env.payload.previous_status == StockStatus.HEALTHY
    assert env.payload.new_status == StockStatus.LOW_STOCK

    forbidden = (
        "work_order",
        "vendor",
        "supplier",
        "site",
        "location",
        "warehouse",
        "bin",
        "reservation",
        "reserved",
        "transfer",
        "purchase",
        "cost",
        "price",
        "valuation",
        "sap",
        "abc",
    )
    for schema in (
        InventorySummaryOut,
        MaterialListItemOut,
        MaterialDetailOut,
        MaterialStockOut,
        StockOperationResponse,
        InventoryStockStatusChangedV1Payload,
    ):
        for field_name in schema.model_fields:
            for term in forbidden:
                assert term not in field_name.lower(), (
                    f"Forbidden field '{field_name}' on {schema.__name__}"
                )

    paths = {p for p in app.openapi()["paths"] if "/inventory" in p}
    assert "/api/v1/inventory/summary" in paths
