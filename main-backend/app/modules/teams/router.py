"""FastAPI HTTP router for Team Management and Memberships."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.database.session import DbSession
from app.modules.access_control.dependencies import require_permission
from app.modules.identity.models import User
from app.modules.teams.schemas import (
    TeamCreateRequest,
    TeamDetailOut,
    TeamExternalMemberUpdateRequest,
    TeamLeadSetRequest,
    TeamMemberAddRequest,
    TeamOut,
    TeamStatusUpdateRequest,
    TeamUpdateRequest,
)
from app.modules.teams.service import TeamService

router = APIRouter(prefix="/teams", tags=["teams"])


@router.get(
    "",
    response_model=list[TeamOut],
    summary="List operational teams",
    description=(
        "Query teams with optional filtering by operational status, user_id, or keyword search."
    ),
)
async def list_teams(
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.read"))],
    status_filter: str | None = Query(None, alias="status"),
    user_id: UUID | None = Query(None),
    search: str | None = Query(None),
) -> list[TeamOut]:
    """List teams for the caller's organization."""
    service = TeamService(db)
    return await service.list_teams(
        actor=current_user,
        status=status_filter,
        user_id=user_id,
        search=search,
    )


@router.post(
    "",
    response_model=TeamDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new team",
    description="Create an operational maintenance team within the organization with optional initial members.",
)
async def create_team(
    payload: TeamCreateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.create"))],
) -> TeamDetailOut:
    """Create a new team."""
    service = TeamService(db)
    team = await service.create_team(current_user, payload)
    await db.commit()
    return team


@router.get(
    "/{team_id}",
    response_model=TeamDetailOut,
    summary="Get team details",
    description="Retrieve team metadata along with its active memberships and designated lead.",
)
async def get_team(
    team_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.read"))],
) -> TeamDetailOut:
    """Fetch details and members of a single team."""
    service = TeamService(db)
    return await service.get_team_detail(current_user, team_id)


@router.patch(
    "/{team_id}",
    response_model=TeamDetailOut,
    summary="Update team details",
    description="Update team name or description.",
)
async def update_team(
    team_id: UUID,
    payload: TeamUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.update"))],
) -> TeamDetailOut:
    """Update team details."""
    service = TeamService(db)
    updated = await service.update_team(current_user, team_id, payload)
    await db.commit()
    return updated


@router.patch(
    "/{team_id}/status",
    response_model=TeamDetailOut,
    summary="Update team operational status",
    description="Transition team status to ACTIVE, INACTIVE, or ARCHIVED.",
)
async def update_team_status(
    team_id: UUID,
    payload: TeamStatusUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.update"))],
) -> TeamDetailOut:
    """Activate, deactivate, or archive a team."""
    service = TeamService(db)
    updated = await service.update_team_status(current_user, team_id, payload)
    await db.commit()
    return updated


# ── Team Membership & Lead Operations ─────────────────────────────────────────


@router.post(
    "/{team_id}/members",
    response_model=TeamDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add team member",
    description=(
        "Add an active user to the team. If designated as LEAD, "
        "previous lead is automatically demoted."
    ),
)
async def add_team_member(
    team_id: UUID,
    payload: TeamMemberAddRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.manage_members"))],
) -> TeamDetailOut:
    """Add a member to a team."""
    service = TeamService(db)
    updated = await service.add_member(current_user, team_id, payload)
    await db.commit()
    return updated


@router.patch(
    "/{team_id}/members/{member_id}",
    response_model=TeamDetailOut,
    summary="Update external team member",
    description="Update an external (non-login) member's display name or role in an EXTERNAL team.",
)
async def update_external_team_member(
    team_id: UUID,
    member_id: UUID,
    payload: TeamExternalMemberUpdateRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.manage_members"))],
) -> TeamDetailOut:
    """Update an external member's name or role."""
    service = TeamService(db)
    updated = await service.update_external_member(current_user, team_id, member_id, payload)
    await db.commit()
    return updated


@router.delete(
    "/{team_id}/members/{user_id}",
    summary="Remove team member",
    description=(
        "Remove a user from a team. If the user was designated as team lead, lead is cleared."
    ),
)
async def remove_team_member(
    team_id: UUID,
    user_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.manage_members"))],
) -> dict[str, str]:
    """Remove a member from a team."""
    service = TeamService(db)
    res = await service.remove_member(current_user, team_id, user_id)
    await db.commit()
    return res


@router.put(
    "/{team_id}/lead",
    response_model=TeamDetailOut,
    summary="Set or clear team lead",
    description="Designate a team lead from existing members, or clear the lead by passing null.",
)
async def set_team_lead(
    team_id: UUID,
    payload: TeamLeadSetRequest,
    db: DbSession,
    current_user: Annotated[User, Depends(require_permission("teams.manage_members"))],
) -> TeamDetailOut:
    """Set or remove the team lead."""
    service = TeamService(db)
    updated = await service.set_team_lead(current_user, team_id, payload)
    await db.commit()
    return updated
