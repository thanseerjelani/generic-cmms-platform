"""Asset models export."""

from __future__ import annotations

from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_attachment import AssetAttachment
from app.modules.assets.models.asset_category import AssetCategory
from app.modules.assets.models.asset_status_history import AssetStatusHistory

__all__ = ["Asset", "AssetAttachment", "AssetCategory", "AssetStatusHistory"]
