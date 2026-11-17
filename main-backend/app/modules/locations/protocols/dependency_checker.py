"""Protocol and registry for external dependency blockers on Location lifecycle operations."""

from __future__ import annotations

from dataclasses import dataclass
from typing import ClassVar, Protocol, runtime_checkable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession


@dataclass
class DependencyBlocker:
    """Represents an external entity blocking a location lifecycle transition."""

    module: str  # e.g., "ASSETS", "WORK_ORDERS", "PM_SCHEDULES"
    entity_type: str  # e.g., "Asset", "WorkOrder"
    entity_id: str
    code: str
    message: str


@runtime_checkable
class LocationDependencyChecker(Protocol):
    """Protocol implemented by domain modules that attach resources to locations."""

    async def check_deactivation_blockers(
        self, location_id: UUID, session: AsyncSession
    ) -> list[DependencyBlocker]:
        """Return a list of active entities preventing location deactivation."""
        ...

    async def check_archive_blockers(
        self, location_id: UUID, session: AsyncSession
    ) -> list[DependencyBlocker]:
        """Return a list of entities preventing location archival."""
        ...


class LocationDependencyRegistry:
    """Thread-safe registry for external module lifecycle blocker providers."""

    _checkers: ClassVar[list[LocationDependencyChecker]] = []

    @classmethod
    def register(cls, checker: LocationDependencyChecker) -> None:
        """Register a new domain dependency checker."""
        if checker not in cls._checkers:
            cls._checkers.append(checker)

    @classmethod
    def unregister(cls, checker: LocationDependencyChecker) -> None:
        """Unregister a dependency checker (useful for test isolation)."""
        if checker in cls._checkers:
            cls._checkers.remove(checker)

    @classmethod
    def clear(cls) -> None:
        """Clear all registered checkers."""
        cls._checkers.clear()

    @classmethod
    async def check_deactivation_blockers(
        cls, location_id: UUID, session: AsyncSession
    ) -> list[DependencyBlocker]:
        """Run all registered checkers.

        Fails closed (aborts transition) if any registered provider raises an unhandled exception.
        """
        blockers: list[DependencyBlocker] = []
        for checker in cls._checkers:
            try:
                res = await checker.check_deactivation_blockers(location_id, session)
                blockers.extend(res)
            except Exception as e:
                # Fail closed: an error in a registered blocker must abort the lifecycle transition
                raise RuntimeError(
                    f"Dependency checker '{checker.__class__.__name__}' "
                    f"failed during deactivation check: {e}"
                ) from e
        return blockers

    @classmethod
    async def check_archive_blockers(
        cls, location_id: UUID, session: AsyncSession
    ) -> list[DependencyBlocker]:
        """Run all registered checkers.

        Fails closed (aborts transition) if any registered provider raises an unhandled exception.
        """
        blockers: list[DependencyBlocker] = []
        for checker in cls._checkers:
            try:
                res = await checker.check_archive_blockers(location_id, session)
                blockers.extend(res)
            except Exception as e:
                # Fail closed
                raise RuntimeError(
                    f"Dependency checker '{checker.__class__.__name__}' "
                    f"failed during archive check: {e}"
                ) from e
        return blockers
