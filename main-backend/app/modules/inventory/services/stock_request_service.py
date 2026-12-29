"""Technician inventory requests with admin approve/reject and stock issue."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.events.outbox import enqueue_outbox_event
from app.modules.access_control.repository import AccessControlRepository
from app.modules.attachments.services.file_service import FileManagementService
from app.modules.identity.models import User
from app.modules.inventory.events import (
    INVENTORY_STOCK_REQUEST_APPROVED_EVENT,
    INVENTORY_STOCK_REQUEST_COLLECTED_EVENT,
    INVENTORY_STOCK_REQUEST_REJECTED_EVENT,
    INVENTORY_STOCK_REQUEST_RETURNED_EVENT,
    INVENTORY_TOOL_ISSUE_ACCEPTED_EVENT,
    INVENTORY_TOOL_ISSUE_REJECTED_EVENT,
    INVENTORY_TOOL_ISSUE_REPORTED_EVENT,
    build_inventory_lifecycle_envelope,
    build_stock_request_created_envelope,
)
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.stock_request import StockRequest
from app.modules.inventory.models.tool_issue import ToolIssue, ToolIssueAttachment
from app.modules.inventory.permissions import INVENTORY_REQUESTS_REVIEW
from app.modules.users.recipient_resolver import resolve_permission_user_ids
from app.modules.inventory.repositories.stock_repository import StockRepository
from app.modules.inventory.schemas.stock_operations import StockIssueRequest, StockReturnRequest
from app.modules.inventory.schemas.stock_request import (
    StockRequestCreate,
    StockRequestListOut,
    StockRequestOut,
    StockRequestReturn,
    StockRequestReview,
)
from app.modules.inventory.schemas.tool_issue import (
    ToolIssueAttachmentOut,
    ToolIssueListOut,
    ToolIssueOut,
    ToolIssueReview,
)
from app.modules.inventory.services.stock_service import StockService

ALLOWED_ISSUE_CATEGORIES = {"Wear and Tear", "Calibration Drift", "Other"}
IMAGE_VIDEO_EXTENSIONS = {".png", ".jpg", ".jpeg", ".mp4", ".mov", ".webm"}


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
        self.file_service = FileManagementService(session)

    @staticmethod
    def _pending_issue_qty(req: StockRequest) -> Decimal:
        total = Decimal("0")
        for issue in getattr(req, "tool_issues", None) or []:
            if issue.status == "PENDING":
                total += issue.quantity or Decimal("0")
        return total

    @classmethod
    def _remaining(cls, req: StockRequest) -> Decimal:
        if req.status == "APPROVED":
            remaining = (
                req.quantity
                - (req.returned_quantity or Decimal("0"))
                - (req.issue_quantity or Decimal("0"))
                - cls._pending_issue_qty(req)
            )
            return remaining if remaining > 0 else Decimal("0")
        if req.status == "PENDING":
            return req.quantity
        return Decimal("0")

    @staticmethod
    def _pending_return(req: StockRequest) -> Decimal:
        pending = (req.returned_quantity or Decimal("0")) - (req.collected_quantity or Decimal("0"))
        return pending if pending > 0 else Decimal("0")

    def _maybe_mark_returned(self, req: StockRequest) -> None:
        accounted = (req.collected_quantity or Decimal("0")) + (req.issue_quantity or Decimal("0"))
        if accounted >= req.quantity and self._pending_return(req) <= 0:
            req.status = "RETURNED"

    async def _can_review(self, actor: User) -> bool:
        perms = await self.ac_repo.get_effective_permissions(actor.id)
        return INVENTORY_REQUESTS_REVIEW in perms

    async def _reviewer_recipient_ids(
        self, organization_id: UUID, *, exclude_user_id: UUID
    ) -> list[UUID]:
        return [
            user_id
            for user_id in await resolve_permission_user_ids(
                self.session, organization_id, INVENTORY_REQUESTS_REVIEW
            )
            if user_id != exclude_user_id
        ]

    def _enqueue_lifecycle_notification(
        self,
        *,
        event_type: str,
        organization_id: UUID,
        stock_request_id: UUID,
        material_id: UUID,
        material_code: str,
        material_name: str,
        quantity: Decimal,
        actor: User,
        technician_user_id: UUID,
        technician_name: str,
        recipient_user_ids: list[UUID],
        tool_issue_id: UUID | None = None,
        note: str | None = None,
        category_label: str | None = None,
    ) -> None:
        recipients = [user_id for user_id in recipient_user_ids if user_id != actor.id]
        if not recipients:
            return
        enqueue_outbox_event(
            self.session,
            build_inventory_lifecycle_envelope(
                event_type=event_type,
                organization_id=organization_id,
                stock_request_id=stock_request_id,
                material_id=material_id,
                material_code=material_code,
                material_name=material_name,
                quantity=quantity,
                actor_user_id=actor.id,
                actor_name=_display_name(actor),
                technician_user_id=technician_user_id,
                technician_name=technician_name,
                recipient_user_ids=recipients,
                occurred_at=datetime.now(timezone.utc),
                tool_issue_id=tool_issue_id,
                note=note,
                category_label=category_label,
            ),
        )

    def _material_labels(self, req: StockRequest) -> tuple[str, str]:
        material = req.material
        if material is None:
            return "", ""
        return material.material_code, material.material_name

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
            issue_quantity=req.issue_quantity or Decimal("0"),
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

    def _issue_to_out(self, issue: ToolIssue) -> ToolIssueOut:
        material = issue.material
        category_label = (
            issue.custom_category.strip()
            if issue.category == "Other" and issue.custom_category
            else issue.category
        )
        attachments: list[ToolIssueAttachmentOut] = []
        for att in issue.attachments or []:
            file_obj = att.file_object
            if file_obj is None:
                continue
            attachments.append(
                ToolIssueAttachmentOut(
                    id=att.id,
                    file_object_id=att.file_object_id,
                    file_name=file_obj.file_name,
                    content_type=file_obj.content_type,
                    file_size_bytes=file_obj.file_size_bytes,
                )
            )
        return ToolIssueOut(
            id=issue.id,
            organization_id=issue.organization_id,
            stock_request_id=issue.stock_request_id,
            material_id=issue.material_id,
            material_code=material.material_code if material is not None else "",
            material_name=material.material_name if material is not None else "",
            quantity=issue.quantity,
            category=issue.category,
            custom_category=issue.custom_category,
            category_label=category_label or issue.category,
            description=issue.description,
            status=issue.status,  # type: ignore[arg-type]
            reported_by_user_id=issue.reported_by_user_id,
            reported_by_name=_display_name(issue.reported_by),
            reviewed_by_user_id=issue.reviewed_by_user_id,
            reviewed_by_name=_display_name(issue.reviewed_by) if issue.reviewed_by else None,
            review_note=issue.review_note,
            created_at=issue.created_at,
            reviewed_at=issue.reviewed_at,
            attachments=attachments,
        )

    def _load_options(self):
        return (
            selectinload(StockRequest.material).selectinload(Material.stock_balance),
            selectinload(StockRequest.requested_by),
            selectinload(StockRequest.reviewed_by),
            selectinload(StockRequest.returned_by),
            selectinload(StockRequest.collected_by),
            selectinload(StockRequest.tool_issues),
        )

    def _issue_load_options(self):
        return (
            selectinload(ToolIssue.material),
            selectinload(ToolIssue.reported_by),
            selectinload(ToolIssue.reviewed_by),
            selectinload(ToolIssue.attachments).selectinload(ToolIssueAttachment.file_object),
            selectinload(ToolIssue.stock_request).selectinload(StockRequest.tool_issues),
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

    async def _load_issue(
        self,
        issue_id: UUID,
        organization_id: UUID,
        *,
        for_update: bool = False,
    ) -> ToolIssue:
        stmt = (
            select(ToolIssue)
            .options(*self._issue_load_options())
            .where(
                ToolIssue.id == issue_id,
                ToolIssue.organization_id == organization_id,
            )
        )
        if for_update:
            stmt = stmt.with_for_update()
        issue = (await self.session.execute(stmt)).scalar_one_or_none()
        if issue is None:
            raise NotFoundError("Tool issue not found.")
        return issue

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
        await self.session.flush()

        recipients = [
            user_id
            for user_id in await resolve_permission_user_ids(
                self.session, org_id, INVENTORY_REQUESTS_REVIEW
            )
            if user_id != actor.id
        ]
        if recipients:
            enqueue_outbox_event(
                self.session,
                build_stock_request_created_envelope(
                    organization_id=org_id,
                    stock_request_id=req.id,
                    material_id=material.id,
                    material_code=material.material_code,
                    material_name=material.material_name,
                    quantity=payload.quantity,
                    purpose_of_use=payload.purpose_of_use,
                    requested_by_user_id=actor.id,
                    requested_by_name=_display_name(actor),
                    recipient_user_ids=recipients,
                    occurred_at=datetime.now(timezone.utc),
                ),
            )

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
        material_code, material_name = self._material_labels(req)
        self._enqueue_lifecycle_notification(
            event_type=INVENTORY_STOCK_REQUEST_APPROVED_EVENT,
            organization_id=org_id,
            stock_request_id=req.id,
            material_id=req.material_id,
            material_code=material_code,
            material_name=material_name,
            quantity=req.quantity,
            actor=actor,
            technician_user_id=req.requested_by_user_id,
            technician_name=_display_name(req.requested_by),
            recipient_user_ids=[req.requested_by_user_id],
            note=payload.review_note,
        )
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
        material_code, material_name = self._material_labels(req)
        self._enqueue_lifecycle_notification(
            event_type=INVENTORY_STOCK_REQUEST_REJECTED_EVENT,
            organization_id=org_id,
            stock_request_id=req.id,
            material_id=req.material_id,
            material_code=material_code,
            material_name=material_name,
            quantity=req.quantity,
            actor=actor,
            technician_user_id=req.requested_by_user_id,
            technician_name=_display_name(req.requested_by),
            recipient_user_ids=[req.requested_by_user_id],
            note=payload.review_note,
        )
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
        material_code, material_name = self._material_labels(req)
        self._enqueue_lifecycle_notification(
            event_type=INVENTORY_STOCK_REQUEST_RETURNED_EVENT,
            organization_id=org_id,
            stock_request_id=req.id,
            material_id=req.material_id,
            material_code=material_code,
            material_name=material_name,
            quantity=quantity,
            actor=actor,
            technician_user_id=req.requested_by_user_id,
            technician_name=_display_name(actor),
            recipient_user_ids=await self._reviewer_recipient_ids(
                org_id, exclude_user_id=actor.id
            ),
            note=payload.remarks,
        )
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
        self._maybe_mark_returned(req)
        material_code, material_name = self._material_labels(req)
        self._enqueue_lifecycle_notification(
            event_type=INVENTORY_STOCK_REQUEST_COLLECTED_EVENT,
            organization_id=org_id,
            stock_request_id=req.id,
            material_id=req.material_id,
            material_code=material_code,
            material_name=material_name,
            quantity=pending,
            actor=actor,
            technician_user_id=req.requested_by_user_id,
            technician_name=_display_name(req.requested_by),
            recipient_user_ids=[req.requested_by_user_id],
        )
        await self.session.commit()
        loaded = await self._load(req.id, org_id)
        return self._to_out(loaded)

    async def report_issue(
        self,
        actor: User,
        request_id: UUID,
        *,
        quantity: Decimal,
        category: str,
        custom_category: str | None = None,
        description: str | None = None,
        files: list[tuple[str, str, bytes]] | None = None,
    ) -> ToolIssueOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")
        req = await self._load(request_id, org_id, for_update=True)
        if req.requested_by_user_id != actor.id:
            raise NotFoundError("Stock request not found.")
        if req.status != "APPROVED":
            raise ConflictError("Only accepted requests can report tool issues.")

        cleaned_category = (category or "").strip()
        if cleaned_category not in ALLOWED_ISSUE_CATEGORIES:
            raise ValidationError("Invalid issue category.")
        cleaned_custom = (custom_category or "").strip() or None
        if cleaned_category == "Other" and not cleaned_custom:
            raise ValidationError("Custom category is required when category is Other.")
        if cleaned_category != "Other":
            cleaned_custom = None

        remaining = self._remaining(req)
        if quantity <= 0 or quantity > remaining:
            raise ValidationError("Issue quantity exceeds the remaining quantity.")

        cleaned_description = (description or "").strip() or None
        issue = ToolIssue(
            organization_id=org_id,
            stock_request_id=req.id,
            material_id=req.material_id,
            quantity=quantity,
            category=cleaned_category,
            custom_category=cleaned_custom,
            description=cleaned_description,
            status="PENDING",
            reported_by_user_id=actor.id,
        )
        self.session.add(issue)
        await self.session.flush()

        for file_name, content_type, data in files or []:
            ext = ""
            if "." in file_name:
                ext = "." + file_name.rsplit(".", 1)[-1].lower()
            if ext not in IMAGE_VIDEO_EXTENSIONS:
                raise ValidationError(
                    "Only image or video attachments are allowed (png, jpg, jpeg, mp4, mov, webm)."
                )
            file_obj = await self.file_service.store_file(
                file_name=file_name,
                content_type=content_type,
                data=data,
                uploaded_by_user_id=actor.id,
            )
            self.session.add(
                ToolIssueAttachment(
                    tool_issue_id=issue.id,
                    file_object_id=file_obj.id,
                )
            )

        material_code, material_name = self._material_labels(req)
        category_label = cleaned_custom if cleaned_category == "Other" else cleaned_category
        self._enqueue_lifecycle_notification(
            event_type=INVENTORY_TOOL_ISSUE_REPORTED_EVENT,
            organization_id=org_id,
            stock_request_id=req.id,
            material_id=req.material_id,
            material_code=material_code,
            material_name=material_name,
            quantity=quantity,
            actor=actor,
            technician_user_id=actor.id,
            technician_name=_display_name(actor),
            recipient_user_ids=await self._reviewer_recipient_ids(
                org_id, exclude_user_id=actor.id
            ),
            tool_issue_id=issue.id,
            note=cleaned_description,
            category_label=category_label,
        )
        await self.session.commit()
        loaded = await self._load_issue(issue.id, org_id)
        return self._issue_to_out(loaded)

    async def list_tool_issues(
        self,
        actor: User,
        *,
        status: str | None = None,
        page: int = 1,
        page_size: int = 50,
    ) -> ToolIssueListOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")

        conditions = [ToolIssue.organization_id == org_id]
        if not await self._can_review(actor):
            conditions.append(ToolIssue.reported_by_user_id == actor.id)
        if status:
            if status not in {"PENDING", "ACCEPTED", "REJECTED"}:
                raise ValidationError("Invalid tool issue status filter.")
            conditions.append(ToolIssue.status == status)

        total = int(
            (
                await self.session.execute(
                    select(func.count()).select_from(ToolIssue).where(*conditions)
                )
            ).scalar_one()
            or 0
        )
        stmt = (
            select(ToolIssue)
            .options(*self._issue_load_options())
            .where(*conditions)
            .order_by(ToolIssue.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return ToolIssueListOut(
            items=[self._issue_to_out(row) for row in rows],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def accept_tool_issue(
        self, actor: User, issue_id: UUID, payload: ToolIssueReview
    ) -> ToolIssueOut:
        """Accept a defect: write off quantity (already issued; not restored to stock)."""
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")
        issue = await self._load_issue(issue_id, org_id, for_update=True)
        if issue.status != "PENDING":
            raise ConflictError("Only pending tool issues can be accepted.")

        req = await self._load(issue.stock_request_id, org_id, for_update=True)
        if req.status not in {"APPROVED", "RETURNED"}:
            raise ConflictError("Tool issue request is no longer eligible.")

        # Quantity was reserved while pending; move it into accepted issue_quantity.
        # Stock stays reduced from the original approve/issue — defects are not restored.
        req.issue_quantity = (req.issue_quantity or Decimal("0")) + issue.quantity
        issue.status = "ACCEPTED"
        issue.reviewed_by_user_id = actor.id
        issue.review_note = payload.review_note
        issue.reviewed_at = datetime.now(timezone.utc)
        self._maybe_mark_returned(req)
        material = issue.material
        self._enqueue_lifecycle_notification(
            event_type=INVENTORY_TOOL_ISSUE_ACCEPTED_EVENT,
            organization_id=org_id,
            stock_request_id=issue.stock_request_id,
            material_id=issue.material_id,
            material_code=material.material_code if material is not None else "",
            material_name=material.material_name if material is not None else "",
            quantity=issue.quantity,
            actor=actor,
            technician_user_id=issue.reported_by_user_id,
            technician_name=_display_name(issue.reported_by),
            recipient_user_ids=[issue.reported_by_user_id],
            tool_issue_id=issue.id,
            note=payload.review_note,
            category_label=issue.custom_category or issue.category,
        )
        await self.session.commit()
        loaded = await self._load_issue(issue.id, org_id)
        return self._issue_to_out(loaded)

    async def reject_tool_issue(
        self, actor: User, issue_id: UUID, payload: ToolIssueReview
    ) -> ToolIssueOut:
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError("User is not associated with an organization.")
        issue = await self._load_issue(issue_id, org_id, for_update=True)
        if issue.status != "PENDING":
            raise ConflictError("Only pending tool issues can be rejected.")
        if not payload.review_note:
            raise ValidationError("Rejection remarks are required.")
        issue.status = "REJECTED"
        issue.reviewed_by_user_id = actor.id
        issue.review_note = payload.review_note
        issue.reviewed_at = datetime.now(timezone.utc)
        material = issue.material
        self._enqueue_lifecycle_notification(
            event_type=INVENTORY_TOOL_ISSUE_REJECTED_EVENT,
            organization_id=org_id,
            stock_request_id=issue.stock_request_id,
            material_id=issue.material_id,
            material_code=material.material_code if material is not None else "",
            material_name=material.material_name if material is not None else "",
            quantity=issue.quantity,
            actor=actor,
            technician_user_id=issue.reported_by_user_id,
            technician_name=_display_name(issue.reported_by),
            recipient_user_ids=[issue.reported_by_user_id],
            tool_issue_id=issue.id,
            note=payload.review_note,
            category_label=issue.custom_category or issue.category,
        )
        await self.session.commit()
        loaded = await self._load_issue(issue.id, org_id)
        return self._issue_to_out(loaded)
