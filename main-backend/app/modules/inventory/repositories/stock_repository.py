"""Repository for concurrency-safe global stock balance updates and ledger writes."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.inventory.models.inventory_transaction import InventoryTransaction
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.stock_balance import StockBalance


class StockRepository:
    """Encapsulates row-locked balance queries and immutable ledger writes."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_material_in_org(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> Material | None:
        """Fetch an organization-scoped Material with its UOM and StockPolicy loaded."""
        stmt = (
            select(Material)
            .options(
                selectinload(Material.unit_of_measure),
                selectinload(Material.stock_policy),
            )
            .where(
                Material.id == material_id,
                Material.organization_id == organization_id,
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def lock_stock_balance(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> StockBalance | None:
        """Acquire a row-level ``SELECT ... FOR UPDATE`` lock on an org-scoped StockBalance."""
        stmt = (
            select(StockBalance)
            .join(Material, StockBalance.material_id == Material.id)
            .where(
                Material.organization_id == organization_id,
                StockBalance.material_id == material_id,
            )
            .with_for_update(of=StockBalance)
            .execution_options(populate_existing=True)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_stock_balance(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> StockBalance | None:
        """Read current org-scoped global StockBalance without locking (for idempotent replays)."""
        stmt = (
            select(StockBalance)
            .join(Material, StockBalance.material_id == Material.id)
            .where(
                Material.organization_id == organization_id,
                StockBalance.material_id == material_id,
            )
            .execution_options(populate_existing=True)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_transaction_by_idempotency_key(
        self,
        organization_id: UUID,
        idempotency_key: str,
    ) -> InventoryTransaction | None:
        """Look up an existing posted transaction by scoped idempotency key."""
        stmt = (
            select(InventoryTransaction)
            .options(selectinload(InventoryTransaction.unit_of_measure))
            .where(
                InventoryTransaction.organization_id == organization_id,
                InventoryTransaction.idempotency_key == idempotency_key,
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def create_transaction(
        self,
        tx: InventoryTransaction,
    ) -> InventoryTransaction:
        """Append an immutable InventoryTransaction within the active DB transaction."""
        self.session.add(tx)
        await self.session.flush()
        return tx
