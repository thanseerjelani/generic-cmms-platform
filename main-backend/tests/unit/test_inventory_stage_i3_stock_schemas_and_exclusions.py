"""Focused unit tests for Stage I-3 stock operation schemas and strict scope exclusions."""

from __future__ import annotations

from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.main import app
from app.modules.inventory.enums import AdjustmentDirection
from app.modules.inventory.models import InventoryTransaction
from app.modules.inventory.schemas import (
    InventoryTransactionOut,
    StockAdjustmentRequest,
    StockIssueRequest,
    StockOperationResponse,
    StockReceiptRequest,
    StockReturnRequest,
)


def test_stock_operation_request_validation_rules() -> None:
    """Verify positive quantities, mandatory reasons, and return reason-or-reference rule."""
    mat_id = uuid4()

    # Receipt: optional reason & reference
    rcpt = StockReceiptRequest(
        material_id=mat_id,
        quantity=Decimal("10"),
        reference_text="  GRN-2026-001  ",
        idempotency_key="  idem-001  ",
    )
    assert rcpt.reason is None
    assert rcpt.reference_text == "GRN-2026-001"
    assert rcpt.idempotency_key == "idem-001"

    with pytest.raises(PydanticValidationError):
        StockReceiptRequest(material_id=mat_id, quantity=Decimal("0"))
    with pytest.raises(PydanticValidationError):
        StockReceiptRequest(material_id=mat_id, quantity=Decimal("-5"))

    # Issue: mandatory non-blank reason
    issue = StockIssueRequest(material_id=mat_id, quantity=Decimal("3"), reason="  Line 2 repair  ")
    assert issue.reason == "Line 2 repair"
    with pytest.raises(PydanticValidationError):
        StockIssueRequest(material_id=mat_id, quantity=Decimal("3"), reason="   ")

    # Return: requires at least one of reason or reference_text
    ret_by_reason = StockReturnRequest(
        material_id=mat_id,
        quantity=Decimal("2"),
        reason="Unused spare returned",
    )
    assert ret_by_reason.reason == "Unused spare returned"
    ret_by_ref = StockReturnRequest(
        material_id=mat_id,
        quantity=Decimal("2"),
        reference_text="RET-101",
    )
    assert ret_by_ref.reference_text == "RET-101"

    with pytest.raises(PydanticValidationError):
        StockReturnRequest(material_id=mat_id, quantity=Decimal("2"))
    with pytest.raises(PydanticValidationError):
        StockReturnRequest(
            material_id=mat_id,
            quantity=Decimal("2"),
            reason="   ",
            reference_text="   ",
        )

    # Adjustment: explicit direction + mandatory non-blank reason
    adj = StockAdjustmentRequest(
        material_id=mat_id,
        adjustment_direction=AdjustmentDirection.DECREASE,
        quantity=Decimal("1"),
        reason="  Cycle count discrepancy  ",
    )
    assert adj.adjustment_direction == AdjustmentDirection.DECREASE
    assert adj.reason == "Cycle count discrepancy"

    with pytest.raises(PydanticValidationError):
        StockAdjustmentRequest(
            material_id=mat_id,
            adjustment_direction=AdjustmentDirection.INCREASE,
            quantity=Decimal("1"),
            reason="   ",
        )


def test_stock_operation_schemas_reject_prohibited_fields() -> None:
    """Verify stock operation payloads strictly forbid cost, site/location, WO, vendor, SAP."""
    mat_id = uuid4()
    prohibited_extras = [
        {"unit_cost": 12.5},
        {"total_cost": 50},
        {"site_id": str(uuid4())},
        {"storage_location_id": str(uuid4())},
        {"destination_storage_location_id": str(uuid4())},
        {"work_order_id": str(uuid4())},
        {"reservation_id": str(uuid4())},
        {"vendor_id": str(uuid4())},
        {"purchase_order_id": str(uuid4())},
        {"sap_plant": "P01"},
        {"abc_class": "A"},
    ]
    for extra in prohibited_extras:
        with pytest.raises(PydanticValidationError):
            StockReceiptRequest(
                material_id=mat_id,
                quantity=Decimal("5"),
                **extra,  # type: ignore[arg-type]
            )
        with pytest.raises(PydanticValidationError):
            StockAdjustmentRequest(
                material_id=mat_id,
                adjustment_direction=AdjustmentDirection.INCREASE,
                quantity=Decimal("5"),
                reason="Cycle count",
                **extra,  # type: ignore[arg-type]
            )


def test_stage_i3_models_schemas_and_routes_preserve_all_exclusions() -> None:
    """Ensure Stage I-3 introduces no transfer, reservation, WO, site, vendor, SAP, or cost."""
    forbidden = (
        "transfer",
        "reservation",
        "reserved",
        "work_order",
        "site",
        "location",
        "warehouse",
        "bin",
        "vendor",
        "purchase",
        "cost",
        "price",
        "valuation",
        "sap",
        "abc",
    )

    for col in InventoryTransaction.__table__.columns:
        for term in forbidden:
            assert term not in col.name.lower(), f"Forbidden column '{col.name}'"

    for schema in (
        StockReceiptRequest,
        StockIssueRequest,
        StockReturnRequest,
        StockAdjustmentRequest,
        StockOperationResponse,
        InventoryTransactionOut,
    ):
        for field_name in schema.model_fields:
            for term in forbidden:
                assert term not in field_name.lower(), (
                    f"Forbidden field '{field_name}' on {schema.__name__}"
                )

    paths = {p for p in app.openapi()["paths"] if "/inventory" in p}
    assert "/api/v1/inventory/receipts" in paths
    assert "/api/v1/inventory/issues" in paths
    assert "/api/v1/inventory/returns" in paths
    assert "/api/v1/inventory/adjustments" in paths
    for path in paths:
        for term in ("transfer", "reservation", "work-order", "work_order", "vendor", "purchase"):
            assert term not in path.lower(), f"Forbidden route '{path}'"
