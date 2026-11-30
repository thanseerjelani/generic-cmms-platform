"""Location dependency checker implementation for the Asset Management module."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.assets.enums import AssetStatus
from app.modules.assets.models.asset import Asset
from app.modules.locations.protocols.dependency_checker import (
    DependencyBlocker,
    LocationDependencyRegistry,
)


class AssetLocationDependencyChecker:
    """Blocks location deactivation or archival if active or non-archived assets are assigned."""

    async def check_deactivation_blockers(
        self, location_id: UUID, session: AsyncSession
    ) -> list[DependencyBlocker]:
        """Block deactivation if active assets are assigned to this location."""
        stmt = (
            select(Asset.id, Asset.asset_code, Asset.name)
            .where(
                Asset.location_id == location_id,
                Asset.status == AssetStatus.ACTIVE.value,
                Asset.archived_at.is_(None),
            )
            .limit(10)
        )
        res = await session.execute(stmt)
        rows = res.all()
        return [
            DependencyBlocker(
                module="ASSETS",
                entity_type="Asset",
                entity_id=str(row.id),
                code="LOCATION_HAS_ACTIVE_ASSETS",
                message=(
                    f"Location is referenced by active asset '{row.name}' ({row.asset_code})."
                ),
            )
            for row in rows
        ]

    async def check_archive_blockers(
        self, location_id: UUID, session: AsyncSession
    ) -> list[DependencyBlocker]:
        """Block archival if any non-archived assets are assigned to this location."""
        stmt = (
            select(Asset.id, Asset.asset_code, Asset.name)
            .where(
                Asset.location_id == location_id,
                Asset.archived_at.is_(None),
            )
            .limit(10)
        )
        res = await session.execute(stmt)
        rows = res.all()
        return [
            DependencyBlocker(
                module="ASSETS",
                entity_type="Asset",
                entity_id=str(row.id),
                code="LOCATION_HAS_ATTACHED_ASSETS",
                message=(
                    f"Location is referenced by non-archived asset '{row.name}' "
                    f"({row.asset_code}). Relocate or archive the asset first."
                ),
            )
            for row in rows
        ]


# Singleton instance
asset_location_dependency_checker = AssetLocationDependencyChecker()


def register_asset_location_dependency() -> None:
    """Register the asset dependency checker with LocationDependencyRegistry."""
    LocationDependencyRegistry.register(asset_location_dependency_checker)
