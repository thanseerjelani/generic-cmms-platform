"""Focused unit tests for Stage I-2 validators, code formatting, and strict exclusions."""

from __future__ import annotations

from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.main import app
from app.modules.inventory.code_generator import (
    format_material_code,
    format_transaction_number,
)
from app.modules.inventory.exceptions import (
    InvalidQuantityPrecisionError,
    StockPolicyValidationError,
    TechnicalSpecificationsValidationError,
)
from app.modules.inventory.models import (
    InventoryTransaction,
    Material,
    MaterialCategory,
    StockBalance,
    StockPolicy,
    UnitOfMeasure,
)
from app.modules.inventory.schemas import (
    InventoryTransactionOut,
    MaterialCategoryCreateRequest,
    MaterialCategoryOut,
    MaterialCreateRequest,
    MaterialDetailOut,
    MaterialListItemOut,
    MaterialStockOut,
    MaterialUpdateRequest,
    StockBalanceOut,
    StockPolicyOut,
    UnitOfMeasureOut,
)
from app.modules.inventory.validators import (
    validate_quantity_precision,
    validate_stock_policy_bounds,
    validate_technical_specifications,
)


def test_code_and_transaction_number_formatting() -> None:
    """Verify MAT-XXXXXX and INVTX-XXXXXX formatting without truncation >= 1,000,000."""
    assert format_material_code(1) == "MAT-000001"
    assert format_material_code(42) == "MAT-000042"
    assert format_material_code(1_000_000) == "MAT-1000000"

    assert format_transaction_number(1) == "INVTX-000001"
    assert format_transaction_number(1_234_567) == "INVTX-1234567"

    with pytest.raises(ValueError):
        format_material_code(0)
    with pytest.raises(ValueError):
        format_transaction_number(-1)


def test_quantity_precision_validation_by_uom() -> None:
    """Verify decimal precision checks enforce each UOM's configured scale."""
    assert (
        validate_quantity_precision(
            Decimal("10.000"),
            decimal_precision=0,
            field_label="Opening stock",
            uom_code="PCS",
        )
        == Decimal("10")
    )
    with pytest.raises(InvalidQuantityPrecisionError):
        validate_quantity_precision(
            Decimal("10.5"),
            decimal_precision=0,
            field_label="Opening stock",
            uom_code="PCS",
        )

    assert (
        validate_quantity_precision(
            Decimal("12.34"),
            decimal_precision=2,
            field_label="Opening stock",
            uom_code="MTR",
        )
        == Decimal("12.34")
    )
    with pytest.raises(InvalidQuantityPrecisionError):
        validate_quantity_precision(
            Decimal("12.345"),
            decimal_precision=2,
            field_label="Opening stock",
            uom_code="MTR",
        )

    assert (
        validate_quantity_precision(
            Decimal("50.125"),
            decimal_precision=3,
            field_label="Opening stock",
            uom_code="LTR",
        )
        == Decimal("50.125")
    )


def test_stock_policy_bounds_validation() -> None:
    """Verify max >= min, non-negative, and UOM precision checks for stock policies."""
    min_q, max_q, reorder_q, safety_q = validate_stock_policy_bounds(
        minimum_quantity=Decimal("5"),
        maximum_quantity=Decimal("20"),
        reorder_point=Decimal("8"),
        safety_stock=Decimal("3"),
        decimal_precision=0,
        uom_code="PCS",
    )
    assert (min_q, max_q, reorder_q, safety_q) == (
        Decimal("5"),
        Decimal("20"),
        Decimal("8"),
        Decimal("3"),
    )

    with pytest.raises(StockPolicyValidationError):
        validate_stock_policy_bounds(
            minimum_quantity=Decimal("20"),
            maximum_quantity=Decimal("10"),
            reorder_point=None,
            safety_stock=None,
            decimal_precision=0,
            uom_code="PCS",
        )

    with pytest.raises(StockPolicyValidationError):
        validate_stock_policy_bounds(
            minimum_quantity=Decimal("-1"),
            maximum_quantity=None,
            reorder_point=None,
            safety_stock=None,
            decimal_precision=0,
            uom_code="PCS",
        )


def test_technical_specifications_validation() -> None:
    """Verify technical specifications accepts clean flat objects and rejects invalid payloads."""
    valid = validate_technical_specifications(
        {"  bore_diameter_mm ": 25, "grade": "  ISO 492 ", "sealed": True}
    )
    assert valid == {"bore_diameter_mm": 25, "grade": "ISO 492", "sealed": True}
    assert validate_technical_specifications({}) is None

    with pytest.raises(TechnicalSpecificationsValidationError):
        validate_technical_specifications({"nested": {"a": 1}})

    with pytest.raises(TechnicalSpecificationsValidationError):
        validate_technical_specifications({f"k{i}": i for i in range(51)})

    with pytest.raises(TechnicalSpecificationsValidationError):
        validate_technical_specifications({"huge": "x" * 256})


def test_material_schemas_reject_forbidden_and_immutable_fields() -> None:
    """Verify client cannot supply material_code, stock edits, SAP, ABC, cost, site, or WO."""
    cat_id = uuid4()
    forbidden_create_payloads = [
        {"material_code": "MAT-999999"},
        {"on_hand_quantity": 50},
        {"reserved_quantity": 5},
        {"available_quantity": 45},
        {"standard_cost": 100},
        {"last_cost": 100},
        {"unit_cost": 50},
        {"abc_class": "A"},
        {"sap_material_number": "SAP-1"},
        {"sap_plant": "P100"},
        {"sap_material_group": "GRP"},
        {"site_id": str(uuid4())},
        {"storage_location_id": str(uuid4())},
        {"work_order_id": str(uuid4())},
    ]
    for extra in forbidden_create_payloads:
        with pytest.raises(PydanticValidationError):
            MaterialCreateRequest(
                material_name="Test Bearing",
                category_id=cat_id,
                **extra,  # type: ignore[arg-type]
            )

    forbidden_update_payloads = [
        {"material_code": "MAT-000002"},
        {"on_hand_quantity": 999},
        {"opening_stock_quantity": 10},
        {"reserved_quantity": 2},
        {"available_quantity": 8},
        {"standard_cost": 10},
        {"abc_class": "B"},
        {"sap_material_number": "SAP-2"},
        {"site_id": str(uuid4())},
        {"work_order_id": str(uuid4())},
    ]
    for extra in forbidden_update_payloads:
        with pytest.raises(PydanticValidationError):
            MaterialUpdateRequest(**extra)  # type: ignore[arg-type]


def test_stage_i2_strict_exclusions_across_models_schemas_routes_and_imports() -> None:
    """Enforce zero SAP, ABC, cost, site/location, reservation, transfer, or Work Order traces."""
    forbidden_substrings = (
        "sap",
        "abc",
        "cost",
        "price",
        "valuation",
        "site",
        "location",
        "warehouse",
        "rack",
        "shelf",
        "bin",
        "work_order",
        "reservation",
        "reserved",
        "available_quantity",
        "transfer",
        "part_number",
    )

    all_models = (
        MaterialCategory,
        UnitOfMeasure,
        Material,
        StockBalance,
        StockPolicy,
        InventoryTransaction,
    )
    for model in all_models:
        for col in model.__table__.columns:
            col_lower = col.name.lower()
            for forbidden in forbidden_substrings:
                assert forbidden not in col_lower, (
                    f"Forbidden column '{col.name}' found on {model.__tablename__}"
                )

    all_schemas = (
        MaterialCategoryCreateRequest,
        MaterialCategoryOut,
        UnitOfMeasureOut,
        MaterialCreateRequest,
        MaterialUpdateRequest,
        MaterialListItemOut,
        MaterialDetailOut,
        MaterialStockOut,
        StockBalanceOut,
        StockPolicyOut,
        InventoryTransactionOut,
    )
    for schema in all_schemas:
        for field_name in schema.model_fields:
            field_lower = field_name.lower()
            for forbidden in forbidden_substrings:
                assert forbidden not in field_lower, (
                    f"Forbidden field '{field_name}' found on {schema.__name__}"
                )

    # Verify zero forbidden routes (no reservations, transfers, work orders, storage locations)
    route_paths = {p for p in app.openapi()["paths"] if "/inventory" in p}
    assert len(route_paths) >= 11
    for path in route_paths:
        lower_path = path.lower()
        for forbidden in (
            "reservation",
            "transfer",
            "work-order",
            "work_order",
            "storage-location",
            "consume",
            "vendor",
            "purchase",
        ):
            assert forbidden not in lower_path, f"Forbidden route path registered: {path}"

    # Verify zero imports of work_orders or locations anywhere in app/modules/inventory
    inv_dir = Path(__file__).resolve().parents[2] / "app" / "modules" / "inventory"
    for py_file in inv_dir.rglob("*.py"):
        content = py_file.read_text(encoding="utf-8")
        assert "app.modules.work_orders" not in content, f"WO import found in {py_file}"
        assert "app.modules.locations" not in content, f"Location import found in {py_file}"
        assert "core.locations" not in content, f"core.locations ref found in {py_file}"
        assert "sap_material_group" not in content, f"SAP field found in {py_file}"
        assert "AbcClass" not in content, f"AbcClass found in {py_file}"
