"""Technician inventory requests with admin approve/reject and stock issue."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.modules.access_control.repository import AccessControlRepository
from app.modules.identity.models import User
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.stock_request import StockRequest
from app.modules.inventory.permissions import INVENTORY_REQUESTS_REVIEW
from app.modules.inventory.repositories.stock_repository import StockRepository
from app.modules.inventory.schemas.stock_operations import StockIssueRequest, StockReturnRequest
from app.modules.inventory.schemas.stock_request import (
    StockRequestCreate,
    StockRequestListOut,
    StockRequestOut,
    StockRequestReturn,
    StockRequestReview,
)
from app.modules.inventory.services.stock_service import StockService


def _display_name(user: User | None) -> str:
    if user is None:
        return "Unknown"
    return user.preferred_display_name or user.full_name


class StockRequestService:
    """Create, list, approve, and reject technician inventory requests."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.stock_service = StockService(repo=StockRepository(session))
        self.ac_repo = AccessControlRepository(session)

    @staticmethod
    def _remaining(req: StockRequest) -> Decimal:
        if req.status == "APPROVED":
            remaining = req.quantity - (req.returned_quantity or Decimal("0"))
            return remaining if remaining > 0 else Decimal("0")
        if req.status == "PENDING":
            return req.quantity
        return Decimal("0")

    @staticmethod
    def _pending_return(req: StockRequest) -> Decimal:
        pending = (req.returned_quantity or Decimal("0")) - (req.collected_quantity or Decimal("0"))
        return pending if pending > 0 else Decimal("0")

    async def _can_review(self, actor: User) -> bool:
        perms = await self.ac_repo.get_effective_permissions(actor.id)
        return INVENTORY_REQUESTS_REVIEW in perms

    def _to_out(self, req: StockRequest) -> StockRequestOut:
        material = req.material
        on_hand = None
        if material is not None and material.stock_balance is not None:
            on_hand = material.stock_balance.on_hand_quantity
        return StockRequestOut(
            id=req.id,
            organization_id=req.organization_id,
            material_id=req.material_id,
            material_code=material.material_code if material is not None else "",
            material_name=material.material_name if material is not None else "",
            dimensions=material.dimensions if material is not None else None,
            material_type=material.material_type if material is not None else None,
            purpose_of_use=req.purpose_of_use,
            requested_by_user_id=req.requested_by_user_id,
            requested_by_name=_display_name(req.requested_by),
            quantity=req.quantity,
            returned_quantity=req.returned_quantity,
            collected_quantity=req.collected_quantity,
            pending_return_quantity=self._pending_return(req),
            remaining_quantity=self._remaining(req),
            status=req.status,  # type: ignore[arg-type]
            reviewed_by_user_id=req.reviewed_by_user_id,
            reviewed_by_name=_display_name(req.reviewed_by) if req.reviewed_by else None,
            review_note=req.review_note,
            return_note=req.return_note,
            returned_by_user_id=req.returned_by_user_id,
            returned_by_name=_display_name(req.returned_by) if req.returned_by else None,
            collected_by_user_id=req.collected_by_user_id,
            collected_by_name=_display_name(req.collected_by) if req.collected_by else None,
            created_at=req.created_at,
            reviewed_at=req.reviewed_at,
            returned_at=req.returned_at,
            collected_at=req.collected_at,
            available_quantity=on_hand,
        )

    def _load_options(self):
        return (
            selectinload(StockRequest.material).selectinload(Material.stock_balance),
            selectinload(StockRequest.requested_by),
            selectinload(StockRequest.reviewed_by),
            selectinload(StockRequest.returned_by),
            selectinload(StockRequest.collected_by),
        )

    async def _load(
        self,
        request_id: UUID,
        organization_id: UUID,
        *,
        for_update: bool = False,
    ) -> StockRequest:
        stmt = (
            select(StockRequest)
            .options(*self._load_options())
            .where(
                StockRequest.id == request_id,
                StockRequest.organization_id == organization_id,
            )
        )
        if for_update:
            stmt = stmt.with_for_update()
        req = (await self.session.execute(stmt)).scalar_one_or_none()
        if req is None:
            raise NotFoundError("Stock request not found.")
        return req

    async def create_request(
        self, actor: User, payload: StockRequestCreate
    ) -> StockRequestOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")

        stmt = (
            select(Material)
            .options(selectinload(Material.stock_balance))
            .where(Material.id == payload.material_id, Material.organization_id == org_id)
        )
        material = (await self.session.execute(stmt)).scalar_one_or_none()
        if material is None or not material.is_active:
            raise NotFoundError("Material not found.")

        available = (
            material.stock_balance.on_hand_quantity
            if material.stock_balance is not None
            else Decimal("0")
        )
        if available < Decimal("1") or payload.quantity > available:
            raise ValidationError("Requested quantity exceeds available stock.")

        pending_stmt = select(StockRequest.id).where(
            StockRequest.organization_id == org_id,
            StockRequest.material_id == material.id,
            StockRequest.requested_by_user_id == actor.id,
            StockRequest.status == "PENDING",
        )
        existing = (await self.session.execute(pending_stmt)).scalar_one_or_none()
        if existing is not None:
            raise ConflictError("A pending request already exists for this material.")

        req = StockRequest(
            organization_id=org_id,
            material_id=material.id,
            requested_by_user_id=actor.id,
            quantity=payload.quantity,
            purpose_of_use=payload.purpose_of_use,
            status="PENDING",
        )
        self.session.add(req)
        await self.session.commit()
        loaded = await self._load(req.id, org_id)
        return self._to_out(loaded)

    async def list_requests(
        self,
        actor: User,
        *,
        status: str | None = None,
        page: int = 1,
        page_size: int = 50,
    ) -> StockRequestListOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")

        conditions = [StockRequest.organization_id == org_id]
        if not await self._can_review(actor):
            conditions.append(StockRequest.requested_by_user_id == actor.id)
        if status:
            if status not in {"PENDING", "APPROVED", "REJECTED", "RETURNED"}:
                raise ValidationError("Invalid request status filter.")
            conditions.append(StockRequest.status == status)

        total = int(
            (
                await self.session.execute(
                    select(func.count()).select_from(StockRequest).where(*conditions)
                )
            ).scalar_one()
            or 0
        )
        stmt = (
            select(StockRequest)
            .options(*self._load_options())
            .where(*conditions)
            .order_by(StockRequest.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return StockRequestListOut(
            items=[self._to_out(row) for row in rows],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def approve_request(
        self, actor: User, request_id: UUID, payload: StockRequestReview
    ) -> StockRequestOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")
        req = await self._load(request_id, org_id, for_update=True)
        if req.status != "PENDING":
            raise ConflictError("Only pending requests can be approved.")

        material_id = req.material_id
        quantity = req.quantity
        await self.stock_service.issue_stock(
            org_id,
            actor.id,
            StockIssueRequest(
                material_id=material_id,
                quantity=quantity,
                reason=f"Approved inventory request {req.id}",
                reference_text=str(req.id),
                idempotency_key=f"stock-request-{req.id}",
            ),
        )
        req = await self._load(request_id, org_id, for_update=True)
        if req.status == "APPROVED":
            return self._to_out(req)
        if req.status != "PENDING":
            raise ConflictError("Only pending requests can be approved.")
        req.status = "APPROVED"
        req.reviewed_by_user_id = actor.id
        req.review_note = payload.review_note
        req.reviewed_at = datetime.now(timezone.utc)
        await self.session.commit()
        loaded = await self._load(req.id, org_id)
        return self._to_out(loaded)

    async def reject_request(
        self, actor: User, request_id: UUID, payload: StockRequestReview
    ) -> StockRequestOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")
        req = await self._load(request_id, org_id, for_update=True)
        if req.status != "PENDING":
            raise ConflictError("Only pending requests can be rejected.")
        if not payload.review_note:
            raise ValidationError("Rejection remarks are required.")
        req.status = "REJECTED"
        req.reviewed_by_user_id = actor.id
        req.review_note = payload.review_note
        req.reviewed_at = datetime.now(timezone.utc)
        await self.session.commit()
        loaded = await self._load(req.id, org_id)
        return self._to_out(loaded)

    async def return_request(
        self, actor: User, request_id: UUID, payload: StockRequestReturn
    ) -> StockRequestOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")
        req = await self._load(request_id, org_id, for_update=True)
        if req.requested_by_user_id != actor.id:
            raise NotFoundError("Stock request not found.")
        if req.status != "APPROVED":
            raise ConflictError("Only accepted requests can be returned.")

        remaining = self._remaining(req)
        quantity = payload.quantity if payload.quantity is not None else remaining
        if quantity <= 0 or quantity > remaining:
            raise ValidationError("Return quantity exceeds the remaining collected quantity.")

        req.returned_quantity = (req.returned_quantity or Decimal("0")) + quantity
        req.return_note = payload.remarks
        req.returned_by_user_id = actor.id
        req.returned_at = datetime.now(timezone.utc)
        await self.session.commit()
        loaded = await self._load(req.id, org_id)
        return self._to_out(loaded)

    async def collect_request(self, actor: User, request_id: UUID) -> StockRequestOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")
        req = await self._load(request_id, org_id, for_update=True)
        pending = self._pending_return(req)
        if pending <= 0:
            raise ConflictError("No returned quantity is waiting for collection.")
        if req.status not in {"APPROVED", "RETURNED"}:
            raise ConflictError("Only returned tools can be collected.")

        collected_after = (req.collected_quantity or Decimal("0")) + pending
        await self.stock_service.return_stock(
            org_id,
            actor.id,
            StockReturnRequest(
                material_id=req.material_id,
                quantity=pending,
                reason=f"Collected inventory request {req.id}",
                reference_text=str(req.id),
                idempotency_key=f"stock-request-collect-{req.id}-{collected_after}",
            ),
        )
        req = await self._load(request_id, org_id, for_update=True)
        if self._pending_return(req) <= 0 and (req.collected_quantity or Decimal("0")) >= collected_after:
            return self._to_out(req)
        req.collected_quantity = collected_after
        req.collected_by_user_id = actor.id
        req.collected_at = datetime.now(timezone.utc)
        if req.collected_quantity >= req.quantity:
            req.status = "RETURNED"
        await self.session.commit()
        loaded = await self._load(req.id, org_id)
        return self._to_out(loaded)
