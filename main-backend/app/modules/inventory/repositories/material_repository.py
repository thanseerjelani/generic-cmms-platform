"""Repository for Parts Inventory Material Master, Global Stock Balance, Policy, and Ledger."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.inventory.models.inventory_transaction import InventoryTransaction
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.unit_of_measure import UnitOfMeasure
from app.modules.inventory.repositories.stock_status_sql import stock_status_sql_expression


class MaterialRepository:
    """Encapsulates persistence for materials, stock_balances, stock_policies, and ledger."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(
        self,
        organization_id: UUID,
        material_id: UUID,
        *,
        populate_existing: bool = False,
    ) -> Material | None:
        """Retrieve a material with its category, UOMs, global balance, and policy."""
        stmt = (
            select(Material)
            .options(
                selectinload(Material.category),
                selectinload(Material.unit_of_measure),
                selectinload(Material.weight_unit),
                selectinload(Material.stock_balance),
                selectinload(Material.stock_policy),
            )
            .where(
                Material.id == material_id,
                Material.organization_id == organization_id,
            )
        )
        if populate_existing:
            stmt = stmt.execution_options(populate_existing=True)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_materials(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        category_id: UUID | None = None,
        material_type: str | None = None,
        inventory_type: str | None = None,
        is_active: bool | None = None,
        is_critical: bool | None = None,
        is_hazardous: bool | None = None,
        stock_status: str | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> tuple[list[Material], int]:
        """Return paginated materials and total count within an organization."""
        base_stmt = select(Material).where(Material.organization_id == organization_id)

        if search and search.strip():
            term = f"%{search.strip()}%"
            base_stmt = base_stmt.where(
                or_(
                    Material.material_code.ilike(term),
                    Material.material_name.ilike(term),
                )
            )
        if category_id is not None:
            base_stmt = base_stmt.where(Material.category_id == category_id)
        if material_type is not None:
            base_stmt = base_stmt.where(Material.material_type == material_type)
        if inventory_type is not None:
            base_stmt = base_stmt.where(Material.inventory_type == inventory_type)
        if is_active is not None:
            base_stmt = base_stmt.where(Material.is_active.is_(is_active))
        if is_critical is not None:
            base_stmt = base_stmt.where(Material.is_critical.is_(is_critical))
        if is_hazardous is not None:
            base_stmt = base_stmt.where(Material.is_hazardous.is_(is_hazardous))
        if stock_status is not None:
            status_expr = stock_status_sql_expression()
            base_stmt = (
                base_stmt.join(StockBalance, StockBalance.material_id == Material.id)
                .join(UnitOfMeasure, UnitOfMeasure.id == Material.unit_of_measure_id)
                .outerjoin(StockPolicy, StockPolicy.material_id == Material.id)
                .where(status_expr == stock_status)
            )

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            base_stmt.options(
                selectinload(Material.category),
                selectinload(Material.unit_of_measure),
                selectinload(Material.stock_balance),
                selectinload(Material.stock_policy),
            )
            .order_by(Material.created_at.desc(), Material.material_code.desc())
            .offset(offset)
            .limit(page_size)
        )
        res = await self.session.execute(items_stmt)
        return list(res.scalars().all()), total

    async def create_material(self, material: Material) -> Material:
        """Stage a Material record in the active transaction and flush."""
        self.session.add(material)
        await self.session.flush()
        return material

    async def create_stock_balance(self, balance: StockBalance) -> StockBalance:
        """Stage the global StockBalance record in the active transaction and flush."""
        self.session.add(balance)
        await self.session.flush()
        return balance

    async def create_stock_policy(self, policy: StockPolicy) -> StockPolicy:
        """Stage the optional global StockPolicy record in the active transaction and flush."""
        self.session.add(policy)
        await self.session.flush()
        return policy

    async def create_transaction(self, tx: InventoryTransaction) -> InventoryTransaction:
        """Stage an immutable InventoryTransaction ledger entry and flush."""
        self.session.add(tx)
        await self.session.flush()
        return tx

    async def has_transactions(self, organization_id: UUID, material_id: UUID) -> bool:
        """Check whether any posted inventory transactions exist for a material."""
        stmt = (
            select(InventoryTransaction.id)
            .where(
                InventoryTransaction.organization_id == organization_id,
                InventoryTransaction.material_id == material_id,
            )
            .limit(1)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none() is not None

    async def list_transactions(
        self,
        organization_id: UUID,
        material_id: UUID,
        *,
        page: int = 1,
        page_size: int = 25,
    ) -> tuple[list[InventoryTransaction], int]:
        """Return paginated immutable transaction history for a material (newest first)."""
        base_stmt = select(InventoryTransaction).where(
            InventoryTransaction.organization_id == organization_id,
            InventoryTransaction.material_id == material_id,
        )

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            base_stmt.options(selectinload(InventoryTransaction.unit_of_measure))
            .order_by(
                InventoryTransaction.created_at.desc(),
                InventoryTransaction.transaction_number.desc(),
            )
            .offset(offset)
            .limit(page_size)
        )
        res = await self.session.execute(items_stmt)
        return list(res.scalars().all()), total
