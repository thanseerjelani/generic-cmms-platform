"""Focused unit tests for Parts Inventory Stage I-1 enums, schemas, and Alembic guard."""

from __future__ import annotations

import ast
import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa
from pydantic import ValidationError as PydanticValidationError

from app.core.exceptions import ValidationError as AppValidationError
from app.modules.inventory.enums import (
    DEFAULT_UNIT_OF_MEASURE_CODE,
    DEFAULT_WEIGHT_UNIT_CODE,
    InventoryType,
    MaterialType,
    TransactionReasonCode,
    TransactionType,
)
from app.modules.inventory.models import MaterialCategory, UnitOfMeasure
from app.modules.inventory.permissions import (
    ALL_GRANULAR_INVENTORY_PERMISSIONS,
    LEGACY_INVENTORY_PERMISSIONS,
)
from app.modules.inventory.schemas import (
    MaterialCategoryCreateRequest,
    MaterialCategoryOut,
    MaterialCategoryUpdateRequest,
    UnitOfMeasureOut,
)


def test_inventory_enums_match_approved_values_and_labels() -> None:
    """Verify exact approved enum values and display labels (no ABC or Draft enums)."""
    assert [e.value for e in InventoryType] == ["INTERNAL", "EXTERNAL"]
    assert InventoryType.INTERNAL.label == "Internal"
    assert InventoryType.EXTERNAL.label == "External"

    assert [e.value for e in MaterialType] == [
        "SPARE_PART",
        "TOOL",
        "RAW_MATERIAL",
        "CONSUMABLE",
        "NON_CONSUMABLE",
        "CHEMICAL",
        "LUBRICANT",
        "OTHER",
    ]
    assert [e.label for e in MaterialType] == [
        "Spare Part",
        "Tool",
        "Raw Material",
        "Consumable",
        "Non-consumable",
        "Chemical",
        "Lubricant",
        "Other",
    ]

    assert [e.value for e in TransactionType] == ["RECEIPT", "ISSUE", "RETURN", "ADJUSTMENT"]
    assert TransactionReasonCode.OPENING_BALANCE.value == "OPENING_BALANCE"
    assert DEFAULT_UNIT_OF_MEASURE_CODE == "PCS"
    assert DEFAULT_WEIGHT_UNIT_CODE == "KG"


def test_category_schema_validation_and_normalization() -> None:
    """Verify whitespace trimming, blank-to-None normalization, and SAP rejection."""
    created = MaterialCategoryCreateRequest(
        name="  Bearings & Seals  ",
        description="  Rolling element bearings  ",
    )
    assert created.name == "Bearings & Seals"
    assert created.description == "Rolling element bearings"

    blank_opt = MaterialCategoryCreateRequest(
        name="Fasteners",
        description="   ",
    )
    assert blank_opt.description is None

    with pytest.raises((AppValidationError, PydanticValidationError)):
        MaterialCategoryCreateRequest(name="   ")

    # Reject removed SAP field explicitly
    with pytest.raises(PydanticValidationError):
        MaterialCategoryCreateRequest(
            name="Valid",
            sap_material_group="MAT-01",  # type: ignore[call-arg]
        )

    updated = MaterialCategoryUpdateRequest(name="  Valves  ", description="   ")
    assert updated.name == "Valves"
    assert updated.description is None


def test_no_cost_sap_abc_location_or_wo_fields_in_stage_i1_models_and_schemas() -> None:
    """Verify Stage I-1 strictly excludes cost, SAP, ABC, site/location, and WO fields."""
    forbidden_substrings = (
        "cost",
        "price",
        "valuation",
        "sap",
        "abc",
        "site",
        "location",
        "warehouse",
        "rack",
        "shelf",
        "bin",
        "work_order",
        "reservation",
    )

    for model in (MaterialCategory, UnitOfMeasure):
        for col in model.__table__.columns:
            col_lower = col.name.lower()
            for forbidden in forbidden_substrings:
                assert forbidden not in col_lower, (
                    f"Forbidden column '{col.name}' found on {model.__tablename__}"
                )

    for schema in (
        MaterialCategoryCreateRequest,
        MaterialCategoryUpdateRequest,
        MaterialCategoryOut,
        UnitOfMeasureOut,
    ):
        for field_name in schema.model_fields:
            field_lower = field_name.lower()
            for forbidden in forbidden_substrings:
                assert forbidden not in field_lower, (
                    f"Forbidden field '{field_name}' found on {schema.__name__}"
                )

    for perm in ALL_GRANULAR_INVENTORY_PERMISSIONS:
        assert "storage_location" not in perm
        assert "transfer" not in perm
        assert "cost" not in perm
        assert "reserve" not in perm
        assert "consume" not in perm

    assert LEGACY_INVENTORY_PERMISSIONS == ("inventory.read", "inventory.issue")


def test_alembic_env_schema_filter_excludes_notifications() -> None:
    """Verify main-backend Alembic include_object manages only core, inventory, and public."""
    env_path = Path(__file__).resolve().parents[2] / "migrations" / "env.py"
    source = env_path.read_text(encoding="utf-8")
    tree = ast.parse(source)

    selected_nodes: list[ast.stmt] = []
    for node in tree.body:
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            if node.target.id == "MANAGED_SCHEMAS":
                selected_nodes.append(node)
        elif isinstance(node, ast.FunctionDef) and node.name == "include_object":
            selected_nodes.append(node)

    assert len(selected_nodes) == 2
    mod_ast = ast.Module(body=selected_nodes, type_ignores=[])
    ast.fix_missing_locations(mod_ast)

    namespace: dict[str, object] = {"sa": sa}
    exec(compile(mod_ast, str(env_path), "exec"), namespace)

    include_object = namespace["include_object"]
    assert callable(include_object)

    meta = sa.MetaData()
    tbl_core = sa.Table("t_core", meta, sa.Column("id", sa.Integer), schema="core")
    tbl_inv = sa.Table("t_inv", meta, sa.Column("id", sa.Integer), schema="inventory")
    tbl_pub = sa.Table("t_pub", meta, sa.Column("id", sa.Integer), schema="public")
    tbl_notif = sa.Table("t_notif", meta, sa.Column("id", sa.Integer), schema="notifications")

    assert include_object(tbl_core, "t_core", "table", False, None) is True
    assert include_object(tbl_inv, "t_inv", "table", False, None) is True
    assert include_object(tbl_pub, "t_pub", "table", False, None) is True
    assert include_object(tbl_notif, "t_notif", "table", False, None) is False

    mig_path = (
        Path(__file__).resolve().parents[2]
        / "migrations"
        / "versions"
        / "0023_inventory_foundation_reference_rbac.py"
    )
    spec = importlib.util.spec_from_file_location("mig_0023", mig_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.revision == "0023"
    assert mod.down_revision == "0022"
