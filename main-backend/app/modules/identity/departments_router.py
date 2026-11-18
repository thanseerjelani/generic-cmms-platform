"""FastAPI HTTP router for Organizational Departments."""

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
    DepartmentCreateRequest,
    DepartmentOut,
    DepartmentUpdateRequest,
)
from app.modules.identity.models import AuditLog, Department, User

router = APIRouter(prefix="/departments", tags=["departments"])


@router.get(
    "",
    response_model=list[DepartmentOut],
    summary="List departments",
    description="Query departments within the caller's organization.",
)
async def list_departments(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("departments.read"))],
    status_filter: str | None = Query(None, alias="status"),
    search: str | None = Query(None),
) -> list[DepartmentOut]:
    """List departments for the caller's organization."""
    if current_user.organization_id is None:
        return []

    stmt = select(Department).where(Department.organization_id == current_user.organization_id)
    if status_filter is not None:
        stmt = stmt.where(Department.status == status_filter.upper())
    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(or_(Department.name.ilike(term), Department.department_code.ilike(term)))

    stmt = stmt.order_by(Department.created_at.desc())
    res = await db.execute(stmt)
    return list(res.scalars().all())


@router.post(
    "",
    response_model=DepartmentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create department",
    description="Create an organizational department. Admin-only by default.",
)
async def create_department(
    payload: DepartmentCreateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("departments.manage"))],
) -> DepartmentOut:
    """Create a new department."""
    org_id = current_user.organization_id
    if org_id is None:
        raise ValidationError(
            "Administrator must be linked to an organization to create departments."
        )

    # Unique code check
    code_stmt = select(Department).where(
        Department.department_code == payload.department_code,
        Department.organization_id == org_id,
    )
    if (await db.execute(code_stmt)).scalar_one_or_none() is not None:
        raise ConflictError(f"Department with code '{payload.department_code}' already exists.")

    # Unique name check
    name_stmt = select(Department).where(
        Department.name == payload.name,
        Department.organization_id == org_id,
    )
    if (await db.execute(name_stmt)).scalar_one_or_none() is not None:
        raise ConflictError(f"Department with name '{payload.name}' already exists.")

    dept = Department(
        organization_id=org_id,
        department_code=payload.department_code,
        name=payload.name,
        description=payload.description,
        status=payload.status,
    )
    db.add(dept)
    await db.flush()

    # Audit log
    audit = AuditLog(
        event_code="DEPARTMENT_CREATED",
        actor_user_id=current_user.id,
        target_type="department",
        target_id=dept.id,
        metadata_={"department_code": dept.department_code, "name": dept.name},
    )
    db.add(audit)
    await db.commit()
    return dept


@router.get(
    "/{department_id}",
    response_model=DepartmentOut,
    summary="Get department details",
    description="Retrieve details of a single department.",
)
async def get_department(
    department_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("departments.read"))],
) -> DepartmentOut:
    """Fetch department by ID."""
    stmt = select(Department).where(
        Department.id == department_id,
        Department.organization_id == current_user.organization_id,
    )
    dept = (await db.execute(stmt)).scalar_one_or_none()
    if dept is None:
        raise NotFoundError("Department not found in this organization.")
    return dept


@router.patch(
    "/{department_id}",
    response_model=DepartmentOut,
    summary="Update department",
    description="Update department details or operational status.",
)
async def update_department(
    department_id: UUID,
    payload: DepartmentUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("departments.manage"))],
) -> DepartmentOut:
    """Update department details."""
    org_id = current_user.organization_id
    stmt = select(Department).where(
        Department.id == department_id,
        Department.organization_id == org_id,
    )
    dept = (await db.execute(stmt)).scalar_one_or_none()
    if dept is None:
        raise NotFoundError("Department not found in this organization.")

    if payload.name is not None and payload.name != dept.name:
        existing = await db.execute(
            select(Department).where(
                Department.name == payload.name, Department.organization_id == org_id
            )
        )
        if existing.scalar_one_or_none() is not None:
            raise ConflictError(f"Department with name '{payload.name}' already exists.")
        dept.name = payload.name

    if payload.description is not None:
        dept.description = payload.description
    if payload.status is not None:
        dept.status = payload.status

    dept.updated_at = datetime.now(timezone.utc)
    audit = AuditLog(
        event_code="DEPARTMENT_UPDATED",
        actor_user_id=current_user.id,
        target_type="department",
        target_id=dept.id,
        metadata_=payload.model_dump(exclude_unset=True),
    )
    db.add(audit)
    await db.commit()
    return dept


@router.delete(
    "/{department_id}",
    response_model=DepartmentOut,
    summary="Delete department",
    description="Permanently delete a department. Related users, shifts, teams, and locations are unlinked (SET NULL).",
)
async def delete_department(
    department_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("departments.manage"))],
) -> DepartmentOut:
    """Hard-delete a department from the organization."""
    stmt = select(Department).where(
        Department.id == department_id,
        Department.organization_id == current_user.organization_id,
    )
    dept = (await db.execute(stmt)).scalar_one_or_none()
    if dept is None:
        raise NotFoundError("Department not found in this organization.")

    deleted = DepartmentOut.model_validate(dept)

    audit = AuditLog(
        event_code="DEPARTMENT_DELETED",
        actor_user_id=current_user.id,
        target_type="department",
        target_id=dept.id,
    )
    db.add(audit)
    await db.delete(dept)
    await db.commit()
    return deleted
