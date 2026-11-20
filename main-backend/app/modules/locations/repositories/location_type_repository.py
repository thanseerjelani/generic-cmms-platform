"""Database repository for Location Types and Transition Matrix operations."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.models import AuditLog
from app.modules.locations.models.location_type import (
    LocationType,
    LocationTypeTransition,
)


class LocationTypeRepository:
    """Repository handling location types catalogue and transition matrix."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_all(self, include_inactive: bool = True) -> list[LocationType]:
        """Fetch all location types ordered by sort_order and name."""
        stmt = select(LocationType)
        if not include_inactive:
            stmt = stmt.where(LocationType.is_active.is_(True))
        stmt = stmt.order_by(LocationType.sort_order, LocationType.name)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_by_id(self, type_id: UUID) -> LocationType | None:
        """Fetch a single location type by ID."""
        stmt = select(LocationType).where(LocationType.id == type_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_code(self, code: str) -> LocationType | None:
        """Fetch a location type by unique code (case-insensitive)."""
        stmt = select(LocationType).where(
            func.lower(LocationType.code) == func.lower(code.strip())
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def create_type(
        self,
        code: str,
        name: str,
        description: str | None = None,
        is_root_type: bool = False,
        is_site_level: bool = False,
        is_active: bool = True,
        sort_order: int = 0,
    ) -> LocationType:
        """Persist a new location type."""
        loc_type = LocationType(
            code=code.strip().upper(),
            name=name.strip(),
            description=description,
            is_root_type=is_root_type,
            is_site_level=is_site_level,
            is_active=is_active,
            sort_order=sort_order,
        )
        self.session.add(loc_type)
        await self.session.flush()
        return loc_type

    async def get_transitions(self) -> list[LocationTypeTransition]:
        """Fetch all currently allowed parent-child type transitions."""
        stmt = select(LocationTypeTransition)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_transitions_in_use(self) -> set[tuple[UUID, UUID]]:
        """Query all (parent_type_id, child_type_id) pairs in use by existing locations."""
        table_exists_stmt = text(
            "SELECT EXISTS ("
            "  SELECT 1 FROM information_schema.tables "
            "  WHERE table_schema = 'core' AND table_name = 'locations'"
            ");"
        )
        res = await self.session.execute(table_exists_stmt)
        if not res.scalar():
            return set()

        stmt = text(
            "SELECT DISTINCT p.location_type_id, c.location_type_id "
            "FROM core.locations c "
            "JOIN core.locations p ON c.parent_location_id = p.id "
            "WHERE c.status != 'ARCHIVED' AND p.status != 'ARCHIVED'"
        )
        res = await self.session.execute(stmt)
        return {(row[0], row[1]) for row in res.all()}

    async def set_transitions(self, pairs: list[tuple[UUID, UUID]]) -> None:
        """Replace the complete transition matrix (allowed-rows-only convention)."""
        # Clear existing transitions
        await self.session.execute(delete(LocationTypeTransition))
        for parent_id, child_id in pairs:
            self.session.add(
                LocationTypeTransition(
                    parent_type_id=parent_id,
                    child_type_id=child_id,
                )
            )
        await self.session.flush()

    async def has_locations(self, type_id: UUID) -> bool:
        """Check if any locations in core.locations reference this type.

        If core.locations is not yet created (Phase 1), returns False.
        """
        table_exists_stmt = text(
            "SELECT EXISTS ("
            "  SELECT 1 FROM information_schema.tables "
            "  WHERE table_schema = 'core' AND table_name = 'locations'"
            ");"
        )
        res = await self.session.execute(table_exists_stmt)
        table_exists = res.scalar()
        if not table_exists:
            return False

        loc_exists_stmt = text(
            "SELECT EXISTS (SELECT 1 FROM core.locations WHERE location_type_id = :type_id);"
        )
        res = await self.session.execute(loc_exists_stmt, {"type_id": type_id})
        return bool(res.scalar())

    async def record_audit_log(
        self,
        event_code: str,
        actor_user_id: UUID | None,
        target_type: str = "location_type",
        target_id: UUID | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> AuditLog:
        """Record an audit trail event."""
        log = AuditLog(
            event_code=event_code,
            actor_user_id=actor_user_id,
            target_type=target_type,
            target_id=target_id,
            metadata_=metadata or {},
        )
        self.session.add(log)
        return log

