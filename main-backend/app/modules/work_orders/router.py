"""FastAPI HTTP router for Core Work Orders (Phase 4 Vertical Slice)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import Response

from app.modules.access_control.dependencies import require_permission
from app.modules.identity.models import User
from app.modules.work_orders.dependencies import (
    get_work_order_execution_service,
    get_work_order_service,
)
from app.modules.work_orders.enums import (
    WorkOrderAssigneeType,
    WorkOrderEvidenceType,
    WorkOrderPriority,
    WorkOrderSourceType,
    WorkOrderStatus,
    WorkType,
)
from app.modules.work_orders.permissions import (
    WORK_ORDERS_APPROVE,
    WORK_ORDERS_ASSIGN,
    WORK_ORDERS_CANCEL,
    WORK_ORDERS_CLOSE,
    WORK_ORDERS_COMPLETE,
    WORK_ORDERS_READ,
    WORK_ORDERS_START,
    WORK_ORDERS_VERIFY,
)
from app.modules.work_orders.schemas import (
    BatchSaveCheckpointResponsesOut,
    BatchSaveCheckpointResponsesRequest,
    PaginatedWorkOrderListResponse,
    PaginatedWorkOrderSubmissionResponse,
    WorkOrderActionNoteRequest,
    WorkOrderAssignmentRequest,
    WorkOrderCancelRequest,
    WorkOrderCheckpointEvidenceOut,
    WorkOrderDetailOut,
    WorkOrderExecutionCompletenessOut,
    WorkOrderExecutionDetailOut,
    WorkOrderExecutionSubmitRequest,
    WorkOrderHoldRequest,
)
from app.modules.work_orders.service import WorkOrderService
from app.modules.work_orders.services.execution_service import WorkOrderExecutionService

router = APIRouter(prefix="/work-orders", tags=["work-orders"])


@router.get(
    "",
    response_model=PaginatedWorkOrderListResponse,
    summary="List organization work orders",
)
async def list_work_orders(
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_READ))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
    status: WorkOrderStatus | None = Query(default=None),
    statuses: list[WorkOrderStatus] | None = Query(default=None),
    priority: WorkOrderPriority | None = Query(default=None),
    work_type: WorkType | None = Query(default=None),
    source_type: WorkOrderSourceType | None = Query(default=None),
    asset_id: UUID | None = Query(default=None),
    location_id: UUID | None = Query(default=None),
    assignee_user_id: UUID | None = Query(default=None),
    assignee_team_id: UUID | None = Query(default=None),
    assignee_type: WorkOrderAssigneeType | None = Query(default=None),
    pm_occurrence_id: UUID | None = Query(default=None),
    pm_schedule_id: UUID | None = Query(default=None),
    due_from: datetime | None = Query(default=None),
    due_to: datetime | None = Query(default=None),
    created_from: datetime | None = Query(default=None),
    created_to: datetime | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    sort_by: Literal[
        "due_at",
        "created_at",
        "work_order_number",
        "priority",
        "status",
        "title",
        "source_type",
    ] = Query(default="due_at"),
    sort_dir: Literal["asc", "desc"] = Query(default="asc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=200),
) -> PaginatedWorkOrderListResponse:
    """List Work Orders scoped to the authenticated user's organization and RBAC visibility."""
    return await service.list_work_orders(
        user=user,
        status=status,
        statuses=statuses,
        priority=priority,
        work_type=work_type,
        source_type=source_type,
        asset_id=asset_id,
        location_id=location_id,
        assignee_user_id=assignee_user_id,
        assignee_team_id=assignee_team_id,
        assignee_type=assignee_type.value if assignee_type else None,
        pm_occurrence_id=pm_occurrence_id,
        pm_schedule_id=pm_schedule_id,
        due_from=due_from,
        due_to=due_to,
        created_from=created_from,
        created_to=created_to,
        search=search,
        sort_by=sort_by,
        sort_dir=sort_dir,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/submissions",
    response_model=PaginatedWorkOrderSubmissionResponse,
    summary="List submitted Work Order checklist executions",
)
async def list_submission_history(
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_READ))],
    execution_service: Annotated[
        WorkOrderExecutionService, Depends(get_work_order_execution_service)
    ],
    search: str | None = Query(default=None),
    asset_id: UUID | None = Query(default=None),
    submitted_by_user_id: UUID | None = Query(default=None),
    assignee_team_id: UUID | None = Query(default=None),
    assignee_type: WorkOrderAssigneeType | None = Query(default=None),
    status_filter: WorkOrderStatus | None = Query(default=None, alias="status"),
    checklist_template_id: UUID | None = Query(default=None),
    submitted_from: datetime | None = Query(default=None),
    submitted_to: datetime | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=200),
) -> PaginatedWorkOrderSubmissionResponse:
    """List submitted checklist-backed Work Orders (read-only Submission History)."""
    return await execution_service.list_submission_history(
        user=user,
        search=search,
        asset_id=asset_id,
        submitted_by_user_id=submitted_by_user_id,
        assignee_team_id=assignee_team_id,
        assignee_type=assignee_type.value if assignee_type else None,
        status=status_filter,
        checklist_template_id=checklist_template_id,
        submitted_from=submitted_from,
        submitted_to=submitted_to,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/{work_order_id}",
    response_model=WorkOrderDetailOut,
    summary="Get work order detail",
)
async def get_work_order_detail(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_READ))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
) -> WorkOrderDetailOut:
    """Return full Work Order detail including provenance, checklist snapshot, and history."""
    return await service.get_work_order_detail(work_order_id, user=user)


@router.post(
    "/{work_order_id}/approve",
    response_model=WorkOrderDetailOut,
    summary="Approve a work order",
)
async def approve_work_order(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_APPROVE))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
    payload: WorkOrderActionNoteRequest | None = Body(default=None),
) -> WorkOrderDetailOut:
    """Approve an OPEN or ASSIGNED Work Order."""
    return await service.approve_work_order(
        work_order_id,
        user=user,
        notes=payload.notes if payload else None,
    )


@router.post(
    "/{work_order_id}/assignments",
    response_model=WorkOrderDetailOut,
    summary="Assign or reassign a work order",
)
async def assign_work_order(
    work_order_id: UUID,
    payload: WorkOrderAssignmentRequest,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_ASSIGN))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
) -> WorkOrderDetailOut:
    """Assign or reassign a Work Order to one primary USER or TEAM."""
    return await service.assign_work_order(work_order_id, user=user, payload=payload)


@router.post(
    "/{work_order_id}/start",
    response_model=WorkOrderDetailOut,
    summary="Start work order execution",
)
async def start_work_order(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_START))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
    payload: WorkOrderActionNoteRequest | None = Body(default=None),
) -> WorkOrderDetailOut:
    """Transition an OPEN/ASSIGNED Work Order into IN_PROGRESS."""
    return await service.start_work_order(
        work_order_id,
        user=user,
        notes=payload.notes if payload else None,
    )


@router.post(
    "/{work_order_id}/hold",
    response_model=WorkOrderDetailOut,
    summary="Place an in-progress work order on hold",
)
async def hold_work_order(
    work_order_id: UUID,
    payload: WorkOrderHoldRequest,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_START))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
) -> WorkOrderDetailOut:
    """Transition an IN_PROGRESS Work Order into ON_HOLD."""
    return await service.hold_work_order(work_order_id, user=user, reason=payload.reason)


@router.post(
    "/{work_order_id}/resume",
    response_model=WorkOrderDetailOut,
    summary="Resume an on-hold work order",
)
async def resume_work_order(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_START))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
    payload: WorkOrderActionNoteRequest | None = Body(default=None),
) -> WorkOrderDetailOut:
    """Resume an ON_HOLD Work Order back into IN_PROGRESS."""
    return await service.resume_work_order(
        work_order_id,
        user=user,
        notes=payload.notes if payload else None,
    )


@router.post(
    "/{work_order_id}/completion",
    response_model=WorkOrderDetailOut,
    summary="Complete work order execution",
)
@router.post(
    "/{work_order_id}/complete",
    response_model=WorkOrderDetailOut,
    summary="Complete work order execution (alias)",
)
async def complete_work_order(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_COMPLETE))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
    payload: WorkOrderActionNoteRequest | None = Body(default=None),
) -> WorkOrderDetailOut:
    """Mark an IN_PROGRESS Work Order as COMPLETED (does not advance PM recurrence)."""
    return await service.complete_work_order(
        work_order_id,
        user=user,
        notes=payload.notes if payload else None,
    )


@router.post(
    "/{work_order_id}/verification",
    response_model=WorkOrderDetailOut,
    summary="Verify a completed work order",
)
async def verify_work_order(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_VERIFY))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
    payload: WorkOrderActionNoteRequest | None = Body(default=None),
) -> WorkOrderDetailOut:
    """Verify a COMPLETED Work Order (qualifying PM milestone when requires_verification=TRUE)."""
    return await service.verify_work_order(
        work_order_id,
        user=user,
        notes=payload.notes if payload else None,
    )


@router.post(
    "/{work_order_id}/close",
    response_model=WorkOrderDetailOut,
    summary="Close a work order",
)
async def close_work_order(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_CLOSE))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
    payload: WorkOrderActionNoteRequest | None = Body(default=None),
) -> WorkOrderDetailOut:
    """Close a VERIFIED or COMPLETED Work Order (qualifying PM milestone when unverified)."""
    return await service.close_work_order(
        work_order_id,
        user=user,
        notes=payload.notes if payload else None,
    )


@router.post(
    "/{work_order_id}/cancel",
    response_model=WorkOrderDetailOut,
    summary="Cancel a work order",
)
async def cancel_work_order(
    work_order_id: UUID,
    payload: WorkOrderCancelRequest,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_CANCEL))],
    service: Annotated[WorkOrderService, Depends(get_work_order_service)],
) -> WorkOrderDetailOut:
    """Cancel an open/active Work Order with a mandatory reason."""
    return await service.cancel_work_order(work_order_id, user=user, reason=payload.reason)


# ── Stage 5.2: Technician Checkpoint Execution & Evidence Endpoints ──────────


@router.get(
    "/{work_order_id}/execution",
    response_model=WorkOrderExecutionDetailOut,
    summary="Get Work Order execution snapshot, responses, evidence, and completeness",
)
async def get_work_order_execution(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_READ))],
    service: Annotated[WorkOrderExecutionService, Depends(get_work_order_execution_service)],
) -> WorkOrderExecutionDetailOut:
    """Return immutable snapshot, saved checkpoint responses, evidence metadata & completeness."""
    return await service.get_execution_detail(work_order_id, user=user)


@router.put(
    "/{work_order_id}/execution/responses",
    response_model=BatchSaveCheckpointResponsesOut,
    summary="Batch save draft checkpoint responses",
)
async def save_work_order_execution_responses(
    work_order_id: UUID,
    payload: BatchSaveCheckpointResponsesRequest,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_COMPLETE))],
    service: Annotated[WorkOrderExecutionService, Depends(get_work_order_execution_service)],
) -> BatchSaveCheckpointResponsesOut:
    """Persist draft checkpoint responses while IN_PROGRESS (strict assigned tech/team)."""
    return await service.save_draft_responses(work_order_id, user=user, payload=payload)


@router.post(
    "/{work_order_id}/execution/evidence",
    response_model=WorkOrderCheckpointEvidenceOut,
    status_code=status.HTTP_201_CREATED,
    summary="Upload checkpoint evidence (PHOTO, VIDEO, DOCUMENT)",
)
async def upload_work_order_execution_evidence(
    work_order_id: UUID,
    checklist_template_version_id: Annotated[UUID, Form(...)],
    template_checkpoint_id: Annotated[UUID, Form(...)],
    evidence_type: Annotated[WorkOrderEvidenceType, Form(...)],
    file: Annotated[UploadFile, File(...)],
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_COMPLETE))],
    service: Annotated[WorkOrderExecutionService, Depends(get_work_order_execution_service)],
) -> WorkOrderCheckpointEvidenceOut:
    """Upload and attach checkpoint evidence atomically via FileManagementService."""
    data = await file.read()
    return await service.upload_evidence(
        work_order_id,
        user=user,
        checklist_template_version_id=checklist_template_version_id,
        template_checkpoint_id=template_checkpoint_id,
        evidence_type=evidence_type,
        file_name=file.filename or "evidence.bin",
        content_type=file.content_type or "application/octet-stream",
        data=data,
    )


@router.get(
    "/{work_order_id}/execution/evidence/{evidence_id}/download",
    summary="Download checkpoint evidence binary",
)
async def download_work_order_execution_evidence(
    work_order_id: UUID,
    evidence_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_READ))],
    service: Annotated[WorkOrderExecutionService, Depends(get_work_order_execution_service)],
) -> Response:
    """Stream authorized BYTEA evidence file content."""
    file_name, content_type, data = await service.download_evidence(
        work_order_id,
        evidence_id,
        user=user,
    )
    safe_name = file_name.replace('"', "_")
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


@router.delete(
    "/{work_order_id}/execution/evidence/{evidence_id}",
    response_model=WorkOrderExecutionCompletenessOut,
    summary="Soft-delete checkpoint evidence attachment",
)
async def delete_work_order_execution_evidence(
    work_order_id: UUID,
    evidence_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_COMPLETE))],
    service: Annotated[WorkOrderExecutionService, Depends(get_work_order_execution_service)],
) -> WorkOrderExecutionCompletenessOut:
    """Soft-delete evidence association while IN_PROGRESS and return updated completeness."""
    return await service.delete_evidence(work_order_id, evidence_id, user=user)


@router.post(
    "/{work_order_id}/execution/submit",
    response_model=WorkOrderDetailOut,
    summary="Validate completeness, submit responses, and complete Work Order atomically",
)
async def submit_work_order_execution(
    work_order_id: UUID,
    user: Annotated[User, Depends(require_permission(WORK_ORDERS_COMPLETE))],
    service: Annotated[WorkOrderExecutionService, Depends(get_work_order_execution_service)],
    payload: WorkOrderExecutionSubmitRequest | None = Body(default=None),
) -> WorkOrderDetailOut:
    """Submit checkpoint execution and transition IN_PROGRESS -> COMPLETED atomically."""
    return await service.submit_execution(
        work_order_id,
        user=user,
        notes=payload.notes if payload else None,
    )
