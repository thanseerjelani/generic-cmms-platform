"""Unit tests for Asset Management enums and SQLAlchemy models."""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import uuid4

from app.modules.assets.enums import AssetLevel, AssetStatus, CriticalityRating
from app.modules.assets.models import Asset, AssetCategory


class TestAssetEnums:
    """Test suite for Asset module enumerations."""

    def test_asset_level_values_and_count(self) -> None:
        """AssetLevel must contain exactly the 7 approved values."""
        expected = {
            "UNASSIGNED",
            "COMPONENT",
            "EQUIPMENT",
            "STATION",
            "LINE",
            "AREA",
            "PLANT",
        }
        actual = {lvl.value for lvl in AssetLevel}
        assert actual == expected
        assert len(AssetLevel) == 7

    def test_asset_status_values_and_count(self) -> None:
        """AssetStatus must contain exactly the 4 approved operational values."""
        expected = {
            "ACTIVE",
            "INACTIVE",
            "UNDER_MAINTENANCE",
            "DECOMMISSIONED",
        }
        actual = {st.value for st in AssetStatus}
        assert actual == expected
        assert len(AssetStatus) == 4
        assert "ARCHIVED" not in actual

    def test_criticality_rating_values_and_count(self) -> None:
        """CriticalityRating must contain exactly the 4 fixed values."""
        expected = {"LOW", "MEDIUM", "HIGH", "CRITICAL"}
        actual = {crit.value for crit in CriticalityRating}
        assert actual == expected
        assert len(CriticalityRating) == 4


class TestAssetCategoryModel:
    """Test suite for AssetCategory SQLAlchemy model structure and attributes."""

    def test_table_metadata(self) -> None:
        """AssetCategory must belong to schema 'core' and table 'asset_categories'."""
        assert AssetCategory.__tablename__ == "asset_categories"
        assert AssetCategory.__table__.schema == "core"

    def test_columns_and_defaults(self) -> None:
        """AssetCategory columns, nullabilities, and defaults must match specification."""
        cols = {c.name: c for c in AssetCategory.__table__.columns}
        assert "id" in cols
        assert cols["id"].primary_key is True

        assert "organization_id" in cols
        assert cols["organization_id"].nullable is False

        assert "name" in cols
        assert cols["name"].nullable is False
        assert cols["name"].type.length == 120

        assert "description" in cols
        assert cols["description"].nullable is True

        assert "is_active" in cols
        assert cols["is_active"].nullable is False

        assert "created_at" in cols
        assert cols["created_at"].nullable is False

        assert "updated_at" in cols
        assert cols["updated_at"].nullable is False

        assert "archived_at" in cols
        assert cols["archived_at"].nullable is True

    def test_constraints_and_indexes(self) -> None:
        """AssetCategory must enforce trimmed non-empty name and uniqueness per org."""
        constraint_names = {c.name for c in AssetCategory.__table__.constraints}
        assert "ck_asset_categories_name_not_empty" in constraint_names
        assert "ck_asset_categories_name_trimmed" in constraint_names

        index_names = {idx.name for idx in AssetCategory.__table__.indexes}
        assert "uq_asset_categories_org_name_lower" in index_names
        assert "ix_asset_categories_organization_id" in index_names

    def test_instantiation_and_normalization(self) -> None:
        """AssetCategory automatically strips leading/trailing whitespace upon creation."""
        org_id = uuid4()
        cat = AssetCategory(
            organization_id=org_id,
            name="  Mechanical Pumps  ",
            description="All pump machinery",
        )
        assert cat.organization_id == org_id
        assert cat.name == "Mechanical Pumps"
        assert cat.description == "All pump machinery"
        assert cat.is_active is True
        assert cat.archived_at is None

    def test_category_archival_state(self) -> None:
        """AssetCategory archival convention: is_active=False and archived_at populated."""
        org_id = uuid4()
        archive_time = datetime.now(timezone.utc)
        cat = AssetCategory(
            organization_id=org_id,
            name="Pumps",
            is_active=False,
            archived_at=archive_time,
        )
        assert cat.is_active is False
        assert cat.archived_at == archive_time


class TestAssetModel:
    """Test suite for Asset master SQLAlchemy model structure and attributes."""

    def test_table_metadata(self) -> None:
        """Asset must belong to schema 'core' and table 'assets'."""
        assert Asset.__tablename__ == "assets"
        assert Asset.__table__.schema == "core"

    def test_required_and_optional_columns(self) -> None:
        """Verify all columns, types, and nullabilities on the Asset model."""
        cols = {c.name: c for c in Asset.__table__.columns}

        # Identity & Organization
        assert cols["id"].primary_key is True
        assert cols["organization_id"].nullable is False
        assert cols["asset_code"].nullable is False
        assert cols["asset_code"].type.length == 40
        assert cols["name"].nullable is False
        assert cols["name"].type.length == 180
        assert cols["description"].nullable is True

        # Classification & Hierarchy
        assert cols["category_id"].nullable is True
        assert cols["asset_level"].nullable is False
        assert cols["status"].nullable is False
        assert cols["parent_asset_id"].nullable is True

        # Physical Location & Department
        assert cols["location_id"].nullable is True
        assert cols["department_id"].nullable is True

        # Equipment Details
        assert cols["manufacturer"].nullable is True
        assert cols["model"].nullable is True
        assert cols["serial_number"].nullable is True
        assert cols["year_of_manufacture"].nullable is True
        assert cols["criticality_rating"].nullable is True

        # Manual Dates
        assert cols["installation_date"].nullable is True
        assert cols["commissioning_date"].nullable is True
        assert cols["last_maintenance_date"].nullable is True
        assert cols["next_maintenance_date"].nullable is True

        # Maintenance Info
        assert cols["maintenance_type"].nullable is True

        # Performance Metrics
        assert cols["planned_production_time_hours"].nullable is True
        assert cols["ideal_cycle_time_minutes"].nullable is True
        assert cols["design_capacity"].nullable is True
        assert cols["capacity_unit"].nullable is True

        # Technical Specifications
        assert cols["technical_specifications"].nullable is True

        # Audit & Archival
        assert cols["created_by_user_id"].nullable is True
        assert cols["updated_by_user_id"].nullable is True
        assert cols["created_at"].nullable is False
        assert cols["updated_at"].nullable is False
        assert cols["archived_at"].nullable is True

    def test_constraints_present(self) -> None:
        """Verify presence of all required check constraints."""
        c_names = {c.name for c in Asset.__table__.constraints}
        expected_constraints = {
            "ck_assets_parent_not_self",
            "ck_assets_name_not_empty",
            "ck_assets_asset_level",
            "ck_assets_status",
            "ck_assets_criticality_rating",
            "ck_assets_year_of_manufacture",
            "ck_assets_planned_production_time",
            "ck_assets_ideal_cycle_time",
            "ck_assets_design_capacity",
            "ck_assets_capacity_unit_required",
        }
        for c in expected_constraints:
            assert c in c_names, f"Missing constraint: {c}"

    def test_indexes_present(self) -> None:
        """Verify presence of all required indexes."""
        idx_names = {idx.name for idx in Asset.__table__.indexes}
        expected_indexes = {
            "uq_assets_asset_code_lower",
            "ix_assets_organization_id",
            "ix_assets_category_id",
            "ix_assets_parent_asset_id",
            "ix_assets_location_id",
            "ix_assets_department_id",
            "ix_assets_status",
            "ix_assets_asset_level",
            "ix_assets_criticality_rating",
            "ix_assets_archived_at",
        }
        for idx in expected_indexes:
            assert idx in idx_names, f"Missing index: {idx}"

    def test_asset_instantiation_defaults(self) -> None:
        """Asset model sets expected Python defaults upon instantiation."""
        org_id = uuid4()
        asset = Asset(
            organization_id=org_id,
            asset_code="ASSET-000001",
            name="Centrifugal Feed Pump 01",
        )
        assert asset.organization_id == org_id
        assert asset.asset_code == "ASSET-000001"
        assert asset.name == "Centrifugal Feed Pump 01"
        assert asset.asset_level == AssetLevel.UNASSIGNED.value
        assert asset.status == AssetStatus.ACTIVE.value
        assert asset.category_id is None
        assert asset.parent_asset_id is None
        assert asset.criticality_rating is None
        assert asset.archived_at is None

    def test_asset_full_attributes_assignment(self) -> None:
        """Asset model supports setting all optional equipment, dates, and metrics."""
        org_id = uuid4()
        asset = Asset(
            organization_id=org_id,
            asset_code="ASSET-000042",
            name="Extrusion Unit A",
            manufacturer="Siemens",
            model="S7-1500",
            serial_number="SN-99887766",
            year_of_manufacture=2021,
            criticality_rating=CriticalityRating.HIGH.value,
            installation_date=date(2021, 6, 15),
            commissioning_date=date(2021, 7, 1),
            last_maintenance_date=date(2026, 1, 10),
            next_maintenance_date=date(2026, 4, 10),
            maintenance_type="Preventive",
            planned_production_time_hours=Decimal("160.00"),
            ideal_cycle_time_minutes=Decimal("1.25"),
            design_capacity=Decimal("5000.00"),
            capacity_unit="units/hr",
            technical_specifications="Voltage: 415V 3-Phase\nRPM: 1450\nPower: 45kW",
        )
        assert asset.manufacturer == "Siemens"
        assert asset.year_of_manufacture == 2021
        assert asset.criticality_rating == "HIGH"
        assert asset.installation_date == date(2021, 6, 15)
        assert asset.last_maintenance_date == date(2026, 1, 10)
        assert asset.planned_production_time_hours == Decimal("160.00")
        assert asset.design_capacity == Decimal("5000.00")
        assert asset.capacity_unit == "units/hr"
        assert "415V" in asset.technical_specifications
