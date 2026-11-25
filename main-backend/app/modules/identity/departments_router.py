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
from app.modules.locations.models.location import Location

router = APIRouter(prefix="/departments", tags=["departments"])


async def _validate_default_location(db: DbSession, location_id: UUID | None) -> Location | None:
    """Ensure optional default location exists and is not archived."""
    if location_id is None:
        return None
    loc = (
        await db.execute(select(Location).where(Location.id == location_id))
    ).scalar_one_or_none()
    if loc is None:
        raise ValidationError("Default location was not found.")
    if loc.status == "ARCHIVED":
        raise ValidationError("Archived locations cannot be set as a department default.")
    return loc


async def _sync_location_department_link(
    db: DbSession,
    *,
    department_id: UUID,
    previous_location_id: UUID | None,
    next_location_id: UUID | None,
) -> None:
    """Keep Location.department_id aligned with Department.default_location_id."""
    if previous_location_id and previous_location_id != next_location_id:
        prev = (
            await db.execute(select(Location).where(Location.id == previous_location_id))
        ).scalar_one_or_none()
        if prev is not None and prev.department_id == department_id:
            prev.department_id = None

    if next_location_id is not None:
        nxt = (
            await db.execute(select(Location).where(Location.id == next_location_id))
        ).scalar_one_or_none()
        if nxt is not None:
            nxt.department_id = department_id
            nxt.updated_at = datetime.now(timezone.utc)


def _to_department_out(dept: Department) -> DepartmentOut:
    """Serialize department including optional default location labels."""
    loc = getattr(dept, "default_location", None)
    return DepartmentOut(
        id=dept.id,
        organization_id=dept.organization_id,
        department_code=dept.department_code,
        name=dept.name,
        description=dept.description,
        default_location_id=dept.default_location_id,
        default_location_name=loc.name if loc is not None else None,
        default_location_code=loc.location_code if loc is not None else None,
        address=dept.address,
        status=dept.status,
        created_at=dept.created_at,
        updated_at=dept.updated_at,
    )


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
    return [_to_department_out(dept) for dept in res.scalars().all()]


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

    await _validate_default_location(db, payload.default_location_id)

    dept = Department(
        organization_id=org_id,
        department_code=payload.department_code,
        name=payload.name,
        description=payload.description,
        default_location_id=payload.default_location_id,
        address=payload.address,
        status=payload.status,
    )
    db.add(dept)
    await db.flush()

    await _sync_location_department_link(
        db,
        department_id=dept.id,
        previous_location_id=None,
        next_location_id=payload.default_location_id,
    )

    # Audit log
    audit = AuditLog(
        event_code="DEPARTMENT_CREATED",
        actor_user_id=current_user.id,
        target_type="department",
        target_id=dept.id,
        metadata_={
            "department_code": dept.department_code,
            "name": dept.name,
            "default_location_id": (
                str(dept.default_location_id) if dept.default_location_id else None
            ),
        },
    )
    db.add(audit)
    await db.commit()
    await db.refresh(dept, attribute_names=["default_location"])
    return _to_department_out(dept)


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
    return _to_department_out(dept)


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

    updates = payload.model_dump(exclude_unset=True)

    if "name" in updates and updates["name"] is not None and updates["name"] != dept.name:
        existing = await db.execute(
            select(Department).where(
                Department.name == updates["name"], Department.organization_id == org_id
            )
        )
        if existing.scalar_one_or_none() is not None:
            raise ConflictError(f"Department with name '{updates['name']}' already exists.")
        dept.name = updates["name"]

    if "description" in updates:
        dept.description = updates["description"]
    if "status" in updates and updates["status"] is not None:
        dept.status = updates["status"]
    if "address" in updates:
        dept.address = updates["address"]

    previous_location_id = dept.default_location_id
    if "default_location_id" in updates:
        next_location_id = updates["default_location_id"]
        await _validate_default_location(db, next_location_id)
        dept.default_location_id = next_location_id
        await _sync_location_department_link(
            db,
            department_id=dept.id,
            previous_location_id=previous_location_id,
            next_location_id=next_location_id,
        )

    dept.updated_at = datetime.now(timezone.utc)
    audit = AuditLog(
        event_code="DEPARTMENT_UPDATED",
        actor_user_id=current_user.id,
        target_type="department",
        target_id=dept.id,
        metadata_={
            k: (str(v) if isinstance(v, UUID) else v) for k, v in updates.items()
        },
    )
    db.add(audit)
    await db.commit()
    await db.refresh(dept, attribute_names=["default_location"])
    return _to_department_out(dept)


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

    deleted = _to_department_out(dept)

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
