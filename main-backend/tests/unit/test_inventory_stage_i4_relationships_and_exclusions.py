"""Focused unit tests for Stage I-4 relationship schemas and strict scope exclusions."""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.main import app
from app.modules.inventory.models import MaterialCompatibleAsset, MaterialDocument
from app.modules.inventory.schemas import (
    CompatibleAssetLinkRequest,
    MaterialAttachExistingDocumentRequest,
    MaterialCompatibleAssetListResponse,
    MaterialCompatibleAssetOut,
    MaterialDocumentListResponse,
    MaterialDocumentOut,
    ReplaceCompatibleAssetsRequest,
)


def test_stage_i4_relationship_schema_validation_rules() -> None:
    """Verify note/caption trimming, duplicate asset rejection, and sort_order bounds."""
    asset_a = uuid4()
    asset_b = uuid4()

    link = CompatibleAssetLinkRequest(asset_id=asset_a, compatibility_note="  Primary shaft seal  ")
    assert link.compatibility_note == "Primary shaft seal"

    blank_note = CompatibleAssetLinkRequest(asset_id=asset_a, compatibility_note="   ")
    assert blank_note.compatibility_note is None

    with pytest.raises(PydanticValidationError):
        CompatibleAssetLinkRequest(asset_id=asset_a, compatibility_note="x" * 501)

    # Replace payload rejects duplicate asset_ids
    with pytest.raises(PydanticValidationError):
        ReplaceCompatibleAssetsRequest(
            items=[
                CompatibleAssetLinkRequest(asset_id=asset_a),
                CompatibleAssetLinkRequest(asset_id=asset_a),
            ]
        )

    valid_replace = ReplaceCompatibleAssetsRequest(
        items=[
            CompatibleAssetLinkRequest(asset_id=asset_a, compatibility_note="Pump A"),
            CompatibleAssetLinkRequest(asset_id=asset_b),
        ]
    )
    assert len(valid_replace.items) == 2

    # Attach existing document validation
    file_id = uuid4()
    doc_req = MaterialAttachExistingDocumentRequest(
        file_object_id=file_id,
        document_type="  DATASHEET ",
        caption="  OEM Spec Sheet ",
        sort_order=2,
    )
    assert doc_req.document_type == "DATASHEET"
    assert doc_req.caption == "OEM Spec Sheet"
    assert doc_req.sort_order == 2

    with pytest.raises(PydanticValidationError):
        MaterialAttachExistingDocumentRequest(file_object_id=file_id, document_type="   ")

    with pytest.raises(PydanticValidationError):
        MaterialAttachExistingDocumentRequest(file_object_id=file_id, sort_order=-1)


def test_stage_i4_schemas_reject_prohibited_extra_fields() -> None:
    """Verify extra='forbid' rejects WO, vendor, team, site/location, reservation, and cost."""
    asset_id = uuid4()
    file_id = uuid4()
    prohibited_extras: list[dict[str, object]] = [
        {"work_order_id": str(uuid4())},
        {"vendor_id": str(uuid4())},
        {"team_id": str(uuid4())},
        {"site_id": str(uuid4())},
        {"location_id": str(uuid4())},
        {"reserved_quantity": 5},
        {"unit_cost": 12.5},
        {"sap_material_group": "SAP-1"},
        {"abc_class": "A"},
    ]

    for extra in prohibited_extras:
        with pytest.raises(PydanticValidationError):
            CompatibleAssetLinkRequest(asset_id=asset_id, **extra)  # type: ignore[arg-type]
        with pytest.raises(PydanticValidationError):
            MaterialAttachExistingDocumentRequest(
                file_object_id=file_id, **extra  # type: ignore[arg-type]
            )


def test_stage_i4_models_schemas_routes_and_imports_preserve_all_exclusions() -> None:
    """Ensure Stage I-4 introduces zero WO, vendor, team, site/location, cost, SAP, or ABC."""
    forbidden_terms = (
        "work_order",
        "vendor",
        "supplier",
        "team",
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
        "binary_data",
    )

    for model in (MaterialCompatibleAsset, MaterialDocument):
        for col in model.__table__.columns:
            col_lower = col.name.lower()
            for term in forbidden_terms:
                assert term not in col_lower, (
                    f"Forbidden column '{col.name}' on {model.__tablename__}"
                )

    for schema in (
        CompatibleAssetLinkRequest,
        ReplaceCompatibleAssetsRequest,
        MaterialCompatibleAssetOut,
        MaterialCompatibleAssetListResponse,
        MaterialAttachExistingDocumentRequest,
        MaterialDocumentOut,
        MaterialDocumentListResponse,
    ):
        for field_name in schema.model_fields:
            field_lower = field_name.lower()
            for term in forbidden_terms:
                assert term not in field_lower, (
                    f"Forbidden field '{field_name}' on {schema.__name__}"
                )

    paths = {p for p in app.openapi()["paths"] if "/inventory" in p}
    assert "/api/v1/inventory/materials/{material_id}/compatible-assets" in paths
    assert "/api/v1/inventory/materials/{material_id}/compatible-assets/{asset_id}" in paths
    assert "/api/v1/inventory/materials/{material_id}/documents" in paths
    assert "/api/v1/inventory/materials/{material_id}/documents/attach-existing" in paths
    assert "/api/v1/inventory/materials/{material_id}/documents/{document_id}/content" in paths
    assert "/api/v1/inventory/materials/{material_id}/documents/{document_id}" in paths

    for path in paths:
        lower_path = path.lower()
        for term in (
            "work-order",
            "work_order",
            "vendor",
            "supplier",
            "team",
            "transfer",
            "reservation",
            "location",
            "site",
            "purchase",
        ):
            assert term not in lower_path, f"Forbidden route '{path}'"

    # Confirm zero imports of prohibited modules inside app/modules/inventory
    inv_dir = Path(__file__).resolve().parents[2] / "app" / "modules" / "inventory"
    for py_file in inv_dir.rglob("*.py"):
        content = py_file.read_text(encoding="utf-8")
        assert "app.modules.work_orders" not in content, f"WO import in {py_file}"
        assert "app.modules.locations" not in content, f"Location import in {py_file}"
        assert "app.modules.vendors" not in content, f"Vendor import in {py_file}"
        assert "app.modules.teams" not in content, f"Team import in {py_file}"
