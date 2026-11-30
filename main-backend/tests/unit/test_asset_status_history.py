"""Unit tests for AssetStatusHistory SQLAlchemy model."""

from __future__ import annotations

from uuid import uuid4

from app.modules.assets.models.asset_status_history import AssetStatusHistory


class TestAssetStatusHistoryModel:
    """Verify entity initialization, defaults, and relationships."""

    def test_instantiation_defaults(self) -> None:
        org_id = uuid4()
        asset_id = uuid4()
        user_id = uuid4()

        hist = AssetStatusHistory(
            organization_id=org_id,
            asset_id=asset_id,
            previous_status="ACTIVE",
            new_status="UNDER_MAINTENANCE",
            reason="Routine check",
            changed_by_user_id=user_id,
        )

        assert hist.organization_id == org_id
        assert hist.asset_id == asset_id
        assert hist.previous_status == "ACTIVE"
        assert hist.new_status == "UNDER_MAINTENANCE"
        assert hist.reason == "Routine check"
        assert hist.changed_by_user_id == user_id

    def test_table_metadata(self) -> None:
        assert AssetStatusHistory.__tablename__ == "asset_status_history"
        assert AssetStatusHistory.__table_args__[-1] == {"schema": "core"}
