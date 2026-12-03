"""Service layer for Parts Inventory Unit of Measure reference data."""

from __future__ import annotations

from app.modules.inventory.enums import DEFAULT_WEIGHT_UNIT_CODE
from app.modules.inventory.exceptions import UnitOfMeasureNotFoundError
from app.modules.inventory.repositories.uom_repository import UnitOfMeasureRepository
from app.modules.inventory.schemas.uom import (
    UnitOfMeasureListResponse,
    UnitOfMeasureOut,
)


class UnitOfMeasureService:
    """Read-only service for controlled Unit of Measure reference records."""

    def __init__(self, repo: UnitOfMeasureRepository) -> None:
        self.repo = repo

    async def list_uoms(
        self,
        *,
        search: str | None = None,
        include_inactive: bool = False,
    ) -> UnitOfMeasureListResponse:
        """List controlled UOM reference records."""
        uoms = await self.repo.list_uoms(
            search=search,
            include_inactive=include_inactive,
        )
        return UnitOfMeasureListResponse(
            items=[UnitOfMeasureOut.model_validate(u) for u in uoms],
            total=len(uoms),
            default_weight_unit_code=DEFAULT_WEIGHT_UNIT_CODE,
        )

    async def get_uom_by_code(self, code: str) -> UnitOfMeasureOut:
        """Retrieve a unit of measure by its stable uppercase code."""
        uom = await self.repo.get_by_code(code)
        if uom is None:
            raise UnitOfMeasureNotFoundError(f"Unit of measure '{code}' was not found.")
        return UnitOfMeasureOut.model_validate(uom)
