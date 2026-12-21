"""Cascade helpers for hard-deleting materials and their dependent inventory rows."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.inventory.models.inventory_transaction import InventoryTransaction
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.material_compatible_asset import MaterialCompatibleAsset
from app.modules.inventory.models.material_document import MaterialDocument
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.stock_request import StockRequest
from app.modules.inventory.models.tool_issue import ToolIssue, ToolIssueAttachment


async def cascade_delete_materials(
    session: AsyncSession,
    organization_id: UUID,
    material_ids: list[UUID],
) -> None:
    """Delete materials and every inventory row that still restricts those materials."""
    if not material_ids:
        return

    issue_ids = list(
        (
            await session.execute(
                select(ToolIssue.id).where(
                    ToolIssue.organization_id == organization_id,
                    ToolIssue.material_id.in_(material_ids),
                )
            )
        ).scalars().all()
    )
    if issue_ids:
        await session.execute(
            delete(ToolIssueAttachment).where(ToolIssueAttachment.tool_issue_id.in_(issue_ids))
        )
        await session.execute(delete(ToolIssue).where(ToolIssue.id.in_(issue_ids)))

    await session.execute(
        delete(StockRequest).where(
            StockRequest.organization_id == organization_id,
            StockRequest.material_id.in_(material_ids),
        )
    )
    await session.execute(
        delete(InventoryTransaction).where(
            InventoryTransaction.organization_id == organization_id,
            InventoryTransaction.material_id.in_(material_ids),
        )
    )
    await session.execute(
        delete(MaterialDocument).where(
            MaterialDocument.organization_id == organization_id,
            MaterialDocument.material_id.in_(material_ids),
        )
    )
    await session.execute(
        delete(MaterialCompatibleAsset).where(
            MaterialCompatibleAsset.organization_id == organization_id,
            MaterialCompatibleAsset.material_id.in_(material_ids),
        )
    )
    await session.execute(delete(StockPolicy).where(StockPolicy.material_id.in_(material_ids)))
    await session.execute(delete(StockBalance).where(StockBalance.material_id.in_(material_ids)))
    await session.execute(
        delete(Material).where(
            Material.organization_id == organization_id,
            Material.id.in_(material_ids),
        )
    )
    await session.flush()
