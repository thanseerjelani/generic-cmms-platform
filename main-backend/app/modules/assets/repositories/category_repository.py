"""Repository for Asset Category database persistence operations."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_category import AssetCategory


class CategoryRepository:
    """Encapsulates database operations for core.asset_categories."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, organization_id: UUID, category_id: UUID) -> AssetCategory | None:
        """Retrieve a category by UUID within an organization."""
        stmt = select(AssetCategory).where(
            AssetCategory.id == category_id,
            AssetCategory.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_name(self, organization_id: UUID, name: str) -> AssetCategory | None:
        """Find category by trimmed case-insensitive name within an organization."""
        trimmed_lower = name.strip().lower()
        stmt = select(AssetCategory).where(
            AssetCategory.organization_id == organization_id,
            func.lower(func.btrim(AssetCategory.name)) == trimmed_lower,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_categories(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        include_archived: bool = False,
    ) -> list[AssetCategory]:
        """List categories within the caller's organization.

        By default, returns active categories only.
        """
        stmt = select(AssetCategory).where(AssetCategory.organization_id == organization_id)
        if not include_archived:
            stmt = stmt.where(AssetCategory.is_active.is_(True))
        if search:
            term = f"%{search.strip()}%"
            stmt = stmt.where(AssetCategory.name.ilike(term))

        stmt = stmt.order_by(AssetCategory.name.asc())
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def create(self, category: AssetCategory) -> AssetCategory:
        """Persist a new AssetCategory entity."""
        self.session.add(category)
        await self.session.flush()
        await self.session.refresh(category)
        return category

    async def has_associated_assets(self, category_id: UUID) -> bool:
        """Check if any asset references this category."""
        stmt = select(Asset.id).where(Asset.category_id == category_id).limit(1)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none() is not None
