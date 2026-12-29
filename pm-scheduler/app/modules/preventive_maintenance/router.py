"""FastAPI HTTP router for PM Scheduler Phases 2 & 3 (/api/v1/pm/*)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Header, Query, Response, status

from app.modules.preventive_maintenance.dependencies import (
    get_pm_assignment_service,
    get_pm_occurrence_query_service,
)
from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    BatchStatus,
    CalendarDueState,
    IntervalUnit,
    OccurrenceStatus,
    ScheduleStatus,
)
from app.modules.preventive_maintenance.schemas.assignment import (
    ActivateAssignmentBatchRequest,
    AssignmentBatchCreateRequest,
    AssignmentBatchDetailOut,
    AssignmentBatchListResponse,
    AssignmentBatchUpdateRequest,
    AssignmentBatchValidationResponse,
    PmScheduleDetailOut,
    PmScheduleListResponse,
)
from app.modules.preventive_maintenance.schemas.occurrence import (
    OccurrenceActionRequest,
    PmCalendarResponse,
    PmEvaluatorDiagnosticsOut,
    PmTodaySummaryResponse,
    ScheduleOccurrenceDetailOut,
    ScheduleOccurrenceListResponse,
)
from app.modules.preventive_maintenance.services.assignment_service import (
    PmAssignmentService,
)
from app.modules.preventive_maintenance.services.occurrence_query_service import (
    PmOccurrenceQueryService,
)

router = APIRouter(tags=["pm-assignments"])


# ── Assignment Batch Endpoints ────────────────────────────────────────────────


@router.post(
    "/assignments",
    response_model=AssignmentBatchDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a draft PM Assignment Batch and independent asset schedules",
)
async def create_assignment_batch(
    payload: AssignmentBatchCreateRequest,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> AssignmentBatchDetailOut:
    """Create a DRAFT Assignment Batch expanding into one PM Schedule per selected asset."""
    return await service.create_assignment_batch(
        user_authorization=authorization,
        payload=payload,
    )


@router.get(
    "/assignments",
    response_model=AssignmentBatchListResponse,
    summary="List PM Assignment Batches within caller scope",
)
async def list_assignment_batches(
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
    batch_status: BatchStatus | None = Query(default=None, alias="status"),
    assignee_type: AssigneeType | None = Query(default=None),
    assignee_user_id: UUID | None = Query(default=None),
    assignee_team_id: UUID | None = Query(default=None),
    search: str | None = Query(default=None, max_length=160),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> AssignmentBatchListResponse:
    """List Assignment Batches scoped to the caller's organization, visibility, and locations."""
    return await service.list_assignment_batches(
        user_authorization=authorization,
        status=batch_status,
        assignee_type=assignee_type,
        assignee_user_id=assignee_user_id,
        assignee_team_id=assignee_team_id,
        search=search,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/assignments/today-summary",
    response_model=PmTodaySummaryResponse,
    summary="Server-backed Assigned Checkpoints Today summary grouped by machine",
)
async def get_pm_today_summary(
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    authorization: str | None = Header(default=None),
    asset_id: UUID | None = Query(default=None),
    checklist_template_id: UUID | None = Query(default=None),
    interval_unit: IntervalUnit | None = Query(default=None),
    assignee_user_id: UUID | None = Query(default=None),
    from_at: datetime | None = Query(default=None),
    to_at: datetime | None = Query(default=None),
) -> PmTodaySummaryResponse:
    """Return persisted due/assigned checkpoints aggregated by machine for Today panel."""
    return await service.get_today_assignment_summary(
        user_authorization=authorization,
        asset_id=asset_id,
        checklist_template_id=checklist_template_id,
        interval_unit=interval_unit,
        assignee_user_id=assignee_user_id,
        from_at=from_at,
        to_at=to_at,
    )


@router.get(
    "/assignments/{batch_id}",
    response_model=AssignmentBatchDetailOut,
    summary="Get PM Assignment Batch detail, child asset states, and asset schedules",
)
async def get_assignment_batch(
    batch_id: UUID,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> AssignmentBatchDetailOut:
    """Retrieve a single PM Assignment Batch within caller scope."""
    return await service.get_assignment_batch(
        user_authorization=authorization,
        batch_id=batch_id,
    )


@router.put(
    "/assignments/{batch_id}",
    response_model=AssignmentBatchDetailOut,
    summary="Update a DRAFT PM Assignment Batch",
)
async def update_assignment_batch(
    batch_id: UUID,
    payload: AssignmentBatchUpdateRequest,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> AssignmentBatchDetailOut:
    """Update draft assets, primary assignee, and per-checkpoint Time Based frequencies."""
    return await service.update_assignment_batch(
        user_authorization=authorization,
        batch_id=batch_id,
        payload=payload,
    )


@router.post(
    "/assignments/{batch_id}/validate",
    response_model=AssignmentBatchValidationResponse,
    summary="Validate a PM Assignment Batch against Core and return per-asset results",
)
async def validate_assignment_batch(
    batch_id: UUID,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> AssignmentBatchValidationResponse:
    """Run live Core validation for template version, assignee, assets, scope, and rules."""
    return await service.validate_assignment_batch(
        user_authorization=authorization,
        batch_id=batch_id,
    )


@router.post(
    "/assignments/{batch_id}/activate",
    response_model=AssignmentBatchDetailOut,
    summary="Activate a PM Assignment Batch (all-or-nothing by default; optional partial)",
)
async def activate_assignment_batch(
    batch_id: UUID,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
    payload: ActivateAssignmentBatchRequest | None = Body(default=None),
) -> AssignmentBatchDetailOut:
    """Revalidate against Core and activate atomically and idempotently."""
    return await service.activate_assignment_batch(
        user_authorization=authorization,
        batch_id=batch_id,
        payload=payload or ActivateAssignmentBatchRequest(),
    )


@router.post(
    "/assignments/{batch_id}/pause",
    response_model=AssignmentBatchDetailOut,
    summary="Pause an active PM Assignment Batch and propagate to active child schedules",
)
async def pause_assignment_batch(
    batch_id: UUID,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> AssignmentBatchDetailOut:
    """Pause an ACTIVE or PARTIALLY_ACTIVE batch and its active asset schedules."""
    return await service.pause_assignment_batch(
        user_authorization=authorization,
        batch_id=batch_id,
    )


@router.post(
    "/assignments/{batch_id}/resume",
    response_model=AssignmentBatchDetailOut,
    summary="Resume a PAUSED PM Assignment Batch with approved D9 catch-up",
)
async def resume_assignment_batch(
    batch_id: UUID,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> AssignmentBatchDetailOut:
    """Resume a PAUSED batch and create at most one overdue catch-up occurrence per schedule."""
    return await service.resume_assignment_batch(
        user_authorization=authorization,
        batch_id=batch_id,
    )


@router.post(
    "/assignments/{batch_id}/archive",
    response_model=AssignmentBatchDetailOut,
    summary="Archive a PM Assignment Batch without deleting historical records",
)
async def archive_assignment_batch(
    batch_id: UUID,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> AssignmentBatchDetailOut:
    """Archive a batch and its non-rejected child schedules while preserving history."""
    return await service.archive_assignment_batch(
        user_authorization=authorization,
        batch_id=batch_id,
    )


# ── Asset-Level PM Schedule Endpoints ─────────────────────────────────────────


@router.get(
    "/schedules",
    response_model=PmScheduleListResponse,
    summary="List independent asset-level PM Schedules within caller scope",
)
async def list_pm_schedules(
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
    asset_id: UUID | None = Query(default=None),
    assignment_batch_id: UUID | None = Query(default=None),
    assignee_type: AssigneeType | None = Query(default=None),
    assignee_user_id: UUID | None = Query(default=None),
    assignee_team_id: UUID | None = Query(default=None),
    schedule_status: ScheduleStatus | None = Query(default=None, alias="status"),
    effective_from: date | None = Query(default=None),
    effective_to: date | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> PmScheduleListResponse:
    """List asset-level PM Schedules filtered by asset, batch, assignee, status, or date."""
    return await service.list_schedules(
        user_authorization=authorization,
        asset_id=asset_id,
        assignment_batch_id=assignment_batch_id,
        assignee_type=assignee_type,
        assignee_user_id=assignee_user_id,
        assignee_team_id=assignee_team_id,
        status=schedule_status,
        effective_from=effective_from,
        effective_to=effective_to,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/schedules/{schedule_id}",
    response_model=PmScheduleDetailOut,
    summary="Get an asset-level PM Schedule and its per-checkpoint frequency rules",
)
async def get_pm_schedule(
    schedule_id: UUID,
    service: Annotated[PmAssignmentService, Depends(get_pm_assignment_service)],
    authorization: str | None = Header(default=None),
) -> PmScheduleDetailOut:
    """Retrieve one asset-level PM Schedule and ONLY its own checkpoint rules."""
    return await service.get_schedule_detail(
        user_authorization=authorization,
        schedule_id=schedule_id,
    )


# ── Phase 3 Calendar / Agenda, Occurrences & Evaluator Diagnostics Endpoints ──


@router.get(
    "/calendar",
    response_model=PmCalendarResponse,
    summary="Query persisted PM occurrences and active next-due rules in a bounded date range",
)
async def get_pm_calendar(
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    from_at: datetime = Query(..., description="Inclusive ISO-8601 window start timestamp"),
    to_at: datetime = Query(..., description="Inclusive ISO-8601 window end timestamp (<= 366d)"),
    authorization: str | None = Header(default=None),
    asset_id: UUID | None = Query(default=None),
    location_id: UUID | None = Query(default=None),
    assignment_batch_id: UUID | None = Query(default=None),
    pm_schedule_id: UUID | None = Query(default=None),
    checklist_template_id: UUID | None = Query(default=None),
    interval_unit: IntervalUnit | None = Query(default=None),
    assignee_type: AssigneeType | None = Query(default=None),
    assignee_user_id: UUID | None = Query(default=None),
    assignee_team_id: UUID | None = Query(default=None),
    occurrence_status: OccurrenceStatus | None = Query(default=None, alias="status"),
    due_state: CalendarDueState | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=1000),
) -> PmCalendarResponse:
    """Return persisted occurrences and persisted active rule next_due_at entries (DG-7)."""
    return await service.get_calendar(
        user_authorization=authorization,
        from_at=from_at,
        to_at=to_at,
        asset_id=asset_id,
        location_id=location_id,
        assignment_batch_id=assignment_batch_id,
        pm_schedule_id=pm_schedule_id,
        checklist_template_id=checklist_template_id,
        interval_unit=interval_unit,
        assignee_type=assignee_type,
        assignee_user_id=assignee_user_id,
        assignee_team_id=assignee_team_id,
        status=occurrence_status,
        due_state=due_state,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/calendar/export",
    summary="Export persisted PM Calendar items as CSV",
)
async def export_pm_calendar_csv(
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    from_at: datetime = Query(..., description="Inclusive ISO-8601 window start timestamp"),
    to_at: datetime = Query(..., description="Inclusive ISO-8601 window end timestamp (<= 366d)"),
    authorization: str | None = Header(default=None),
    asset_id: UUID | None = Query(default=None),
    location_id: UUID | None = Query(default=None),
    assignment_batch_id: UUID | None = Query(default=None),
    pm_schedule_id: UUID | None = Query(default=None),
    checklist_template_id: UUID | None = Query(default=None),
    interval_unit: IntervalUnit | None = Query(default=None),
    assignee_type: AssigneeType | None = Query(default=None),
    assignee_user_id: UUID | None = Query(default=None),
    assignee_team_id: UUID | None = Query(default=None),
    occurrence_status: OccurrenceStatus | None = Query(default=None, alias="status"),
    due_state: CalendarDueState | None = Query(default=None),
) -> Response:
    """Export filtered persisted PM Calendar items as a downloadable CSV."""
    csv_text, filename = await service.export_calendar_csv(
        user_authorization=authorization,
        from_at=from_at,
        to_at=to_at,
        asset_id=asset_id,
        location_id=location_id,
        assignment_batch_id=assignment_batch_id,
        pm_schedule_id=pm_schedule_id,
        checklist_template_id=checklist_template_id,
        interval_unit=interval_unit,
        assignee_type=assignee_type,
        assignee_user_id=assignee_user_id,
        assignee_team_id=assignee_team_id,
        status=occurrence_status,
        due_state=due_state,
    )
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/occurrences",
    response_model=ScheduleOccurrenceListResponse,
    summary="List durable PM Schedule Occurrences within caller scope",
)
async def list_pm_occurrences(
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    authorization: str | None = Header(default=None),
    from_due_at: datetime | None = Query(default=None),
    to_due_at: datetime | None = Query(default=None),
    asset_id: UUID | None = Query(default=None),
    location_id: UUID | None = Query(default=None),
    assignment_batch_id: UUID | None = Query(default=None),
    pm_schedule_id: UUID | None = Query(default=None),
    assignee_type: AssigneeType | None = Query(default=None),
    assignee_user_id: UUID | None = Query(default=None),
    assignee_team_id: UUID | None = Query(default=None),
    occurrence_status: OccurrenceStatus | None = Query(default=None, alias="status"),
    overdue_only: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> ScheduleOccurrenceListResponse:
    """List persisted PM occurrences with server-side filtering and pagination."""
    return await service.list_occurrences(
        user_authorization=authorization,
        from_due_at=from_due_at,
        to_due_at=to_due_at,
        asset_id=asset_id,
        location_id=location_id,
        assignment_batch_id=assignment_batch_id,
        pm_schedule_id=pm_schedule_id,
        assignee_type=assignee_type,
        assignee_user_id=assignee_user_id,
        assignee_team_id=assignee_team_id,
        status=occurrence_status,
        overdue_only=overdue_only,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/occurrences/{occurrence_id}",
    response_model=ScheduleOccurrenceDetailOut,
    summary="Get one PM Schedule Occurrence and its immutable checkpoint membership",
)
async def get_pm_occurrence_detail(
    occurrence_id: UUID,
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    authorization: str | None = Header(default=None),
) -> ScheduleOccurrenceDetailOut:
    """Retrieve one PM occurrence with immutable 7-field checkpoint membership (IDOR-safe 404)."""
    return await service.get_occurrence_detail(
        user_authorization=authorization,
        occurrence_id=occurrence_id,
    )


@router.post(
    "/occurrences/{occurrence_id}/retry-generation",
    response_model=ScheduleOccurrenceDetailOut,
    summary="Retry Work Order generation for a failed or stalled PM occurrence",
)
async def retry_pm_occurrence_generation(
    occurrence_id: UUID,
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    authorization: str | None = Header(default=None),
    payload: OccurrenceActionRequest | None = Body(default=None),
) -> ScheduleOccurrenceDetailOut:
    """Re-stage Core Work Order creation preserving occurrence identity and idempotency key."""
    return await service.retry_occurrence_generation(
        user_authorization=authorization,
        occurrence_id=occurrence_id,
        reason=payload.reason if payload else None,
    )


@router.post(
    "/occurrences/{occurrence_id}/reissue",
    response_model=ScheduleOccurrenceDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Reissue a replacement PM occurrence after Core Work Order cancellation",
)
async def reissue_cancelled_pm_occurrence(
    occurrence_id: UUID,
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    authorization: str | None = Header(default=None),
    payload: OccurrenceActionRequest | None = Body(default=None),
) -> ScheduleOccurrenceDetailOut:
    """Create a replacement occurrence with a new idempotency key for a CANCELLED occurrence."""
    return await service.reissue_cancelled_occurrence(
        user_authorization=authorization,
        occurrence_id=occurrence_id,
        reason=payload.reason if payload else None,
    )


@router.post(
    "/occurrences/{occurrence_id}/skip",
    response_model=ScheduleOccurrenceDetailOut,
    summary="Explicitly skip an eligible PM occurrence while preserving recurrence cadence",
)
async def skip_pm_occurrence(
    occurrence_id: UUID,
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    authorization: str | None = Header(default=None),
    payload: OccurrenceActionRequest | None = Body(default=None),
) -> ScheduleOccurrenceDetailOut:
    """Skip a DUE, GENERATION_FAILED, or CANCELLED occurrence under Option A (OD-4.5A)."""
    return await service.skip_occurrence(
        user_authorization=authorization,
        occurrence_id=occurrence_id,
        reason=payload.reason if payload else None,
    )


@router.get(
    "/diagnostics/evaluator",
    response_model=PmEvaluatorDiagnosticsOut,
    summary="Get persisted PM due evaluator diagnostics within permitted scope",
)
async def get_pm_evaluator_diagnostics(
    service: Annotated[PmOccurrenceQueryService, Depends(get_pm_occurrence_query_service)],
    authorization: str | None = Header(default=None),
) -> PmEvaluatorDiagnosticsOut:
    """Return lightweight persisted scheduler counts (requires pm.occurrences.view_scoped)."""
    return await service.get_evaluator_diagnostics(user_authorization=authorization)
