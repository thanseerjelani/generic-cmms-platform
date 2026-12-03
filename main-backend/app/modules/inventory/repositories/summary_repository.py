"""Repository for lightweight organization-scoped Parts Inventory summary counts."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.inventory.enums import StockStatus
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.material_category import MaterialCategory
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.unit_of_measure import UnitOfMeasure
from app.modules.inventory.repositories.stock_status_sql import stock_status_sql_expression


class InventorySummaryRepository:
    """Computes live organization-scoped Inventory summary metrics directly from PostgreSQL."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_summary_counts(self, organization_id: UUID) -> dict[str, int]:
        """Aggregate Material, StockStatus, and Category counts for one organization."""
        status_expr = stock_status_sql_expression()

        mat_stmt = (
            select(
                func.count(Material.id).label("total_materials"),
                func.count(case((Material.is_active.is_(True), 1))).label("active_materials"),
                func.count(case((Material.is_active.is_(False), 1))).label("inactive_materials"),
                func.count(case((Material.is_critical.is_(True), 1))).label("critical_materials"),
                func.count(case((Material.is_hazardous.is_(True), 1))).label("hazardous_materials"),
                func.count(case((status_expr == StockStatus.OUT_OF_STOCK.value, 1))).label(
                    "out_of_stock_materials"
                ),
                func.count(case((status_expr == StockStatus.LOW_STOCK.value, 1))).label(
                    "low_stock_materials"
                ),
                func.count(case((status_expr == StockStatus.BELOW_MINIMUM.value, 1))).label(
                    "below_minimum_materials"
                ),
                func.count(case((status_expr == StockStatus.OVER_MAXIMUM.value, 1))).label(
                    "over_maximum_materials"
                ),
                func.count(case((status_expr == StockStatus.HEALTHY.value, 1))).label(
                    "healthy_materials"
                ),
            )
            .select_from(Material)
            .join(StockBalance, StockBalance.material_id == Material.id)
            .join(UnitOfMeasure, UnitOfMeasure.id == Material.unit_of_measure_id)
            .outerjoin(StockPolicy, StockPolicy.material_id == Material.id)
            .where(Material.organization_id == organization_id)
        )
        mat_row = (await self.session.execute(mat_stmt)).one()

        cat_stmt = select(
            func.count(MaterialCategory.id).label("total_categories"),
            func.count(case((MaterialCategory.is_active.is_(True), 1))).label("active_categories"),
            func.count(case((MaterialCategory.is_active.is_(False), 1))).label(
                "inactive_categories"
            ),
        ).where(MaterialCategory.organization_id == organization_id)
        cat_row = (await self.session.execute(cat_stmt)).one()

        return {
            "total_materials": int(mat_row.total_materials or 0),
            "active_materials": int(mat_row.active_materials or 0),
            "inactive_materials": int(mat_row.inactive_materials or 0),
            "critical_materials": int(mat_row.critical_materials or 0),
            "hazardous_materials": int(mat_row.hazardous_materials or 0),
            "total_categories": int(cat_row.total_categories or 0),
            "active_categories": int(cat_row.active_categories or 0),
            "inactive_categories": int(cat_row.inactive_categories or 0),
            "out_of_stock_materials": int(mat_row.out_of_stock_materials or 0),
            "low_stock_materials": int(mat_row.low_stock_materials or 0),
            "below_minimum_materials": int(mat_row.below_minimum_materials or 0),
            "over_maximum_materials": int(mat_row.over_maximum_materials or 0),
            "healthy_materials": int(mat_row.healthy_materials or 0),
        }
