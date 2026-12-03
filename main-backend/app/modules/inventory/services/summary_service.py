"""Service layer for the lightweight Parts Inventory Summary API (Stage I-5)."""

from __future__ import annotations

from uuid import UUID

from app.modules.inventory.repositories.summary_repository import InventorySummaryRepository
from app.modules.inventory.schemas.summary import InventorySummaryOut


class InventorySummaryService:
    """Provides live organization-scoped summary counts for Parts Inventory."""

    def __init__(self, repo: InventorySummaryRepository) -> None:
        self.repo = repo

    async def get_summary(self, organization_id: UUID) -> InventorySummaryOut:
        """Compute live Material, Category, and derived StockStatus summary counts."""
        counts = await self.repo.get_summary_counts(organization_id)
        return InventorySummaryOut(**counts)
