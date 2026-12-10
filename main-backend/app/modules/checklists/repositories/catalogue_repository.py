"""Repository layer for the global Checklist Group Catalogue and Checkpoint Library."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.checklists.models.catalogue import (
    ChecklistGroupCatalog,
    CheckpointLibraryItem,
)


class ChecklistCatalogueRepository:
    """Persistence queries for global checklist groups and checkpoint library items."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_groups(
        self,
        *,
        search: str | None = None,
        include_inactive: bool = False,
    ) -> list[tuple[ChecklistGroupCatalog, int]]:
        """List standard groups ordered by ``display_order`` with active checkpoint counts."""
        count_subq = (
            select(
                CheckpointLibraryItem.group_catalog_id.label("group_id"),
                func.count(CheckpointLibraryItem.id).label("checkpoint_count"),
            )
            .where(CheckpointLibraryItem.is_active.is_(True))
            .group_by(CheckpointLibraryItem.group_catalog_id)
            .subquery()
        )

        stmt = select(
            ChecklistGroupCatalog,
            func.coalesce(count_subq.c.checkpoint_count, 0),
        ).outerjoin(
            count_subq,
            ChecklistGroupCatalog.id == count_subq.c.group_id,
        )

        if not include_inactive:
            stmt = stmt.where(ChecklistGroupCatalog.is_active.is_(True))

        if search:
            pattern = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    ChecklistGroupCatalog.name.ilike(pattern),
                    ChecklistGroupCatalog.code.ilike(pattern),
                )
            )

        stmt = stmt.order_by(ChecklistGroupCatalog.display_order.asc())
        rows = (await self.session.execute(stmt)).all()
        return [(row[0], int(row[1])) for row in rows]

    async def get_group_by_id(self, group_id: UUID) -> ChecklistGroupCatalog | None:
        """Fetch a checklist group by UUID."""
        stmt = select(ChecklistGroupCatalog).where(ChecklistGroupCatalog.id == group_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_group_by_code(self, code: str) -> ChecklistGroupCatalog | None:
        """Fetch a checklist group by normalized uppercase code."""
        stmt = select(ChecklistGroupCatalog).where(
            ChecklistGroupCatalog.code == code.strip().upper()
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_library_items(
        self,
        *,
        group_id: UUID | None = None,
        group_code: str | None = None,
        search: str | None = None,
        validation_state: str | None = None,
        include_inactive: bool = False,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[CheckpointLibraryItem], int]:
        """List checkpoint library items with filtering and server-side pagination."""
        base_stmt = select(CheckpointLibraryItem).join(
            ChecklistGroupCatalog,
            CheckpointLibraryItem.group_catalog_id == ChecklistGroupCatalog.id,
        )

        if not include_inactive:
            base_stmt = base_stmt.where(
                CheckpointLibraryItem.is_active.is_(True),
                ChecklistGroupCatalog.is_active.is_(True),
            )

        if group_id is not None:
            base_stmt = base_stmt.where(CheckpointLibraryItem.group_catalog_id == group_id)

        if group_code is not None:
            base_stmt = base_stmt.where(ChecklistGroupCatalog.code == group_code.strip().upper())

        if validation_state is not None:
            base_stmt = base_stmt.where(CheckpointLibraryItem.validation_state == validation_state)

        if search:
            pattern = f"%{search.strip()}%"
            base_stmt = base_stmt.where(
                or_(
                    CheckpointLibraryItem.description.ilike(pattern),
                    CheckpointLibraryItem.code.ilike(pattern),
                    CheckpointLibraryItem.source_pages.ilike(pattern),
                )
            )

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            base_stmt.order_by(
                ChecklistGroupCatalog.display_order.asc(),
                CheckpointLibraryItem.display_order.asc(),
            )
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self.session.execute(items_stmt)).scalars().all())
        return items, total

    async def get_library_item_by_id(self, item_id: UUID) -> CheckpointLibraryItem | None:
        """Fetch a checkpoint library item by UUID."""
        stmt = select(CheckpointLibraryItem).where(CheckpointLibraryItem.id == item_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_library_item_by_code(self, code: str) -> CheckpointLibraryItem | None:
        """Fetch a checkpoint library item by normalized uppercase code."""
        stmt = select(CheckpointLibraryItem).where(
            CheckpointLibraryItem.code == code.strip().upper()
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()
