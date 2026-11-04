"""FastAPI HTTP router for Operational Shifts."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import or_, select

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.database.session import DbSession
from app.modules.access_control.dependencies import require_permission
from app.modules.identity.department_schemas import (
    ShiftCreateRequest,
    ShiftOut,
    ShiftUpdateRequest,
)
from app.modules.identity.models import AuditLog, Department, Shift, User

router = APIRouter(prefix="/shifts", tags=["shifts"])


@router.get(
    "",
    response_model=list[ShiftOut],
    summary="List shifts",
    description="Query operational shifts within the caller's organization.",
)
async def list_shifts(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("shifts.read"))],
    department_id: UUID | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    search: str | None = Query(None),
) -> list[ShiftOut]:
    """List operational shifts for the organization."""
    if current_user.organization_id is None:
        return []

    stmt = select(Shift).where(Shift.organization_id == current_user.organization_id)
    if department_id is not None:
        stmt = stmt.where(Shift.department_id == department_id)
    if status_filter is not None:
        stmt = stmt.where(Shift.status == status_filter.upper())
    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(or_(Shift.name.ilike(term), Shift.shift_code.ilike(term)))

    stmt = stmt.order_by(Shift.created_at.desc())
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.post(
    "",
    response_model=ShiftOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create shift",
    description="Create an operational shift. Admin-only by default.",
)
async def create_shift(
    payload: ShiftCreateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("shifts.manage"))],
) -> ShiftOut:
    """Create a new shift."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError("Administrator must be linked to an organization to create shifts.")

    # Unique code check
    code_stmt = select(Shift).where(
        Shift.shift_code == payload.shift_code,
        Shift.organization_id == org_id,
    )
    if (await db.execute(code_stmt)).scalar_one_or_none() is not None:
        raise ConflictError(f"Shift with code '{payload.shift_code}' already exists.")

    # Validate department if supplied
    if payload.department_id is not None:
        dept_stmt = select(Department).where(
            Department.id == payload.department_id,
            Department.organization_id == org_id,
        )
        if (await db.execute(dept_stmt)).scalar_one_or_none() is None:
            raise NotFoundError("Department not found in this organization.")

    shift = Shift(
        organization_id=org_id,
        department_id=payload.department_id,
        shift_code=payload.shift_code,
        name=payload.name,
        start_time=payload.start_time,
        end_time=payload.end_time,
        crosses_midnight=payload.crosses_midnight,
        working_days=payload.working_days,
        status=payload.status,
    )
    db.add(shift)
    await db.flush()

    audit = AuditLog(
        event_code="SHIFT_CREATED",
        actor_user_id=current_user.id,
        target_type="shift",
        target_id=shift.id,
        metadata_={"shift_code": shift.shift_code, "name": shift.name},
    )
    db.add(audit)
    await db.commit()
    return shift


@router.get(
    "/{shift_id}",
    response_model=ShiftOut,
    summary="Get shift details",
    description="Retrieve details of a single shift.",
)
async def get_shift(
    shift_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("shifts.read"))],
) -> ShiftOut:
    """Fetch shift by ID."""
    stmt = select(Shift).where(
        Shift.id == shift_id,
        Shift.organization_id == current_user.organization_id,
    )
    shift = (await db.execute(stmt)).scalar_one_or_none()
    if shift is None:
        raise NotFoundError("Shift not found in this organization.")
    return shift


@router.patch(
    "/{shift_id}",
    response_model=ShiftOut,
    summary="Update shift",
    description="Update shift details or operational status.",
)
async def update_shift(
    shift_id: UUID,
    payload: ShiftUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("shifts.manage"))],
) -> ShiftOut:
    """Update shift details."""
    org_id = current_user.organization_id
    stmt = select(Shift).where(
        Shift.id == shift_id,
        Shift.organization_id == org_id,
    )
    shift = (await db.execute(stmt)).scalar_one_or_none()
    if shift is None:
        raise NotFoundError("Shift not found in this organization.")

    if payload.department_id is not None:
        dept_stmt = select(Department).where(
            Department.id == payload.department_id,
            Department.organization_id == org_id,
        )
        if (await db.execute(dept_stmt)).scalar_one_or_none() is None:
            raise NotFoundError("Department not found in this organization.")
        shift.department_id = payload.department_id

    if payload.name is not None:
        shift.name = payload.name
    if payload.start_time is not None:
        shift.start_time = payload.start_time
    if payload.end_time is not None:
        shift.end_time = payload.end_time
    if payload.crosses_midnight is not None:
        shift.crosses_midnight = payload.crosses_midnight
    if payload.working_days is not None:
        shift.working_days = payload.working_days
    if payload.status is not None:
        shift.status = payload.status

    shift.updated_at = datetime.now(timezone.utc)
    audit = AuditLog(
        event_code="SHIFT_UPDATED",
        actor_user_id=current_user.id,
        target_type="shift",
        target_id=shift.id,
        metadata_=payload.model_dump(exclude_unset=True, mode="json"),
    )
    db.add(audit)
    await db.commit()
    return shift


@router.delete(
    "/{shift_id}",
    response_model=ShiftOut,
    summary="Deactivate shift",
    description="Deactivate a shift (lifecycle transition without physical deletion).",
)
async def delete_shift(
    shift_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("shifts.manage"))],
) -> ShiftOut:
    """Deactivate shift to preserve historical records."""
    stmt = select(Shift).where(
        Shift.id == shift_id,
        Shift.organization_id == current_user.organization_id,
    )
    shift = (await db.execute(stmt)).scalar_one_or_none()
    if shift is None:
        raise NotFoundError("Shift not found in this organization.")

    shift.status = "INACTIVE"
    shift.updated_at = datetime.now(timezone.utc)

    audit = AuditLog(
        event_code="SHIFT_DEACTIVATED",
        actor_user_id=current_user.id,
        target_type="shift",
        target_id=shift.id,
    )
    db.add(audit)
    await db.commit()
    return shift
