"""API endpoints for Roles and Permissions."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import _get_db_session
from app.modules.access_control.dependencies import (
    require_active_user,
    require_permission,
)
from app.modules.access_control.policy_engine import is_role_assignable
from app.modules.access_control.repository import AccessControlRepository
from app.modules.access_control.schemas import (
    PermissionOut,
    RoleCreateRequest,
    RoleCreateResponse,
    RoleDetailOut,
    RoleOut,
    RoleUpdateRequest,
)
from app.modules.access_control.service import AccessControlService
from app.modules.identity.models import User

router = APIRouter(tags=["Access Control"])


@router.get("/roles", response_model=list[RoleOut])
async def list_roles(
    current_user: Annotated[User, Depends(require_active_user)],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
    assignable_only: bool = False,
) -> list[RoleOut]:
    """List system roles plus active custom roles belonging to the caller's organization.

    Never returns another organization's custom roles.
    If ``assignable_only=True``, only roles that the caller has authority
    to assign under PolicyEngine rules are returned.
    Each returned role includes an explicitly evaluated ``is_assignable``.
    """
    repo = AccessControlRepository(session)
    roles = await repo.get_all_roles(organization_id=current_user.organization_id)

    actor_roles = await repo.get_user_roles(current_user.id)
    actor_role_codes = {r.code for r in actor_roles}
    actor_perms = await repo.get_effective_permissions(current_user.id)

    result: list[RoleOut] = []
    for r in roles:
        target_is_custom = not r.is_system
        assignable = is_role_assignable(
            actor_role_codes,
            r.code,
            actor_perms,
            target_is_custom=target_is_custom,
        )
        if assignable_only and not assignable:
            continue
        role_out = RoleOut(
            id=r.id,
            code=r.code,
            name=r.name,
            description=r.description,
            is_system=r.is_system,
            is_active=r.is_active,
            is_assignable=assignable,
            organization_id=r.organization_id,
        )
        result.append(role_out)
    return result


@router.get("/roles/{role_id}", response_model=RoleDetailOut)
async def get_role(
    role_id: UUID,
    current_user: Annotated[User, Depends(require_active_user)],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> RoleDetailOut:
    """Retrieve detailed role metadata and granted permissions for a role in scope."""
    service = AccessControlService(session)
    return await service.get_role_detail(current_user, role_id)


@router.post(
    "/roles",
    response_model=RoleCreateResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_role(
    payload: RoleCreateRequest,
    current_user: Annotated[User, Depends(require_permission("rbac.roles.manage"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> RoleCreateResponse:
    """Create a new custom role within the caller's organization.

    Requires the 'rbac.roles.manage' permission.
    Supports either creating from scratch or creating from a built-in template snapshot.
    """
    service = AccessControlService(session)
    new_role = await service.create_custom_role(current_user, payload)
    await session.commit()
    return new_role


@router.patch("/roles/{role_id}", response_model=RoleDetailOut)
async def update_role(
    role_id: UUID,
    payload: RoleUpdateRequest,
    current_user: Annotated[User, Depends(require_permission("rbac.roles.manage"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> RoleDetailOut:
    """Update name, description, or permission grants of an organization custom role.

    Requires the 'rbac.roles.manage' permission. System roles cannot be updated.
    """
    service = AccessControlService(session)
    updated = await service.update_custom_role(current_user, role_id, payload)
    await session.commit()
    return updated


@router.delete("/roles/{role_id}")
async def deactivate_role(
    role_id: UUID,
    current_user: Annotated[User, Depends(require_permission("rbac.roles.manage"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> dict[str, str]:
    """Deactivate an organization custom role.

    Requires the 'rbac.roles.manage' permission.
    System roles cannot be deactivated.
    Fails with conflict if the role is assigned to any user or pending invite.
    """
    service = AccessControlService(session)
    res = await service.deactivate_custom_role(current_user, role_id)
    await session.commit()
    return res


@router.get("/permissions", response_model=list[PermissionOut])
async def list_permissions(
    _: Annotated[User, Depends(require_permission("rbac.permissions.read"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> list[PermissionOut]:
    """List the complete system permission catalogue.

    Requires the 'rbac.permissions.read' permission (granted to Admin and Manager).
    Exposes assignable_to_custom_roles eligibility flags.
    """
    repo = AccessControlRepository(session)
    permissions = await repo.get_all_permissions()
    return [PermissionOut.model_validate(p) for p in permissions]
