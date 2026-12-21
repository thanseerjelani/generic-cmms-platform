"""Repository for Parts Inventory Material Category persistence operations."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.inventory.models.material import Material
from app.modules.inventory.models.material_category import MaterialCategory


class MaterialCategoryRepository:
    """Encapsulates database operations for inventory.material_categories."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(
        self,
        organization_id: UUID,
        category_id: UUID,
    ) -> MaterialCategory | None:
        """Retrieve a material category by UUID strictly within an organization."""
        stmt = select(MaterialCategory).where(
            MaterialCategory.id == category_id,
            MaterialCategory.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_name(
        self,
        organization_id: UUID,
        name: str,
    ) -> MaterialCategory | None:
        """Find a material category by trimmed case-insensitive name within an organization."""
        normalized = name.strip().lower()
        stmt = select(MaterialCategory).where(
            MaterialCategory.organization_id == organization_id,
            func.lower(func.btrim(MaterialCategory.name)) == normalized,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_categories(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        include_inactive: bool = False,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[MaterialCategory], int]:
        """Return paginated material categories and total count for an organization."""
        base_stmt = select(MaterialCategory).where(
            MaterialCategory.organization_id == organization_id
        )
        if not include_inactive:
            base_stmt = base_stmt.where(MaterialCategory.is_active.is_(True))
        if search and search.strip():
            term = f"%{search.strip()}%"
            base_stmt = base_stmt.where(MaterialCategory.name.ilike(term))

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            base_stmt.order_by(MaterialCategory.name.asc())
            .offset(offset)
            .limit(page_size)
        )
        res = await self.session.execute(items_stmt)
        return list(res.scalars().all()), total

    async def create(self, category: MaterialCategory) -> MaterialCategory:
        """Persist a new MaterialCategory entity within the current transaction."""
        self.session.add(category)
        await self.session.flush()
        await self.session.refresh(category)
        return category

    async def count_materials(
        self,
        organization_id: UUID,
        category_id: UUID,
    ) -> int:
        """Count materials currently assigned to a category within the organization."""
        stmt = select(func.count()).select_from(Material).where(
            Material.organization_id == organization_id,
            Material.category_id == category_id,
        )
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    async def delete(self, category: MaterialCategory) -> None:
        """Hard-delete a material category within the current transaction."""
        await self.session.delete(category)
        await self.session.flush()
