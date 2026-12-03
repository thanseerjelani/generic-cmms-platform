"""Repository for Parts Inventory Unit of Measure reference data."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.inventory.models.unit_of_measure import UnitOfMeasure


class UnitOfMeasureRepository:
    """Encapsulates read queries for inventory.units_of_measure."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(self, uom_id: UUID) -> UnitOfMeasure | None:
        """Retrieve a unit of measure by UUID."""
        stmt = select(UnitOfMeasure).where(UnitOfMeasure.id == uom_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_code(self, code: str) -> UnitOfMeasure | None:
        """Retrieve a unit of measure by normalized uppercase code."""
        normalized = code.strip().upper()
        stmt = select(UnitOfMeasure).where(
            func.upper(func.btrim(UnitOfMeasure.code)) == normalized
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_uoms(
        self,
        *,
        search: str | None = None,
        include_inactive: bool = False,
    ) -> list[UnitOfMeasure]:
        """List units of measure ordered by code."""
        stmt = select(UnitOfMeasure)
        if not include_inactive:
            stmt = stmt.where(UnitOfMeasure.is_active.is_(True))
        if search and search.strip():
            term = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    UnitOfMeasure.code.ilike(term),
                    UnitOfMeasure.name.ilike(term),
                )
            )
        stmt = stmt.order_by(UnitOfMeasure.code.asc())
        res = await self.session.execute(stmt)
        return list(res.scalars().all())
