"""Business service for Team Management, Memberships, and Leads."""

from __future__ import annotations

from typing import TYPE_CHECKING
from uuid import UUID

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.modules.access_control.exceptions import PermissionDeniedError
from app.modules.access_control.repository import AccessControlRepository
from app.modules.teams.repository import TeamRepository
from app.modules.teams.schemas import (
    TeamCreateRequest,
    TeamDetailOut,
    TeamLeadSetRequest,
    TeamMemberAddRequest,
    TeamMemberOut,
    TeamOut,
    TeamStatusUpdateRequest,
    TeamUpdateRequest,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from app.modules.identity.models import User


class TeamService:
    """Service managing team creation, updates, membership, and lead synchronizations."""

    _ORG_WIDE_TEAM_ROLES = frozenset({"ADMIN", "MANAGER", "SUPERVISOR"})
    _ORG_WIDE_TEAM_PERMISSIONS = frozenset(
        {"teams.create", "teams.update", "teams.manage_members"}
    )

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = TeamRepository(session)
        self.ac_repo = AccessControlRepository(session)

    async def _can_view_all_teams(self, actor: User) -> bool:
        """Admins, managers, supervisors, and team admins see every org team."""
        roles = await self.ac_repo.get_user_roles(actor.id)
        role_codes = {role.code.upper() for role in roles}
        if role_codes & self._ORG_WIDE_TEAM_ROLES:
            return True
        perms = await self.ac_repo.get_effective_permissions(actor.id)
        return bool(perms & self._ORG_WIDE_TEAM_PERMISSIONS)

    async def create_team(self, actor: User, req: TeamCreateRequest) -> TeamDetailOut:
        """Create a new team within the caller's organization with optional initial members and lead."""
        org_id = actor.organization_id
        if org_id is None:
            raise ValidationError(
                "Administrator must be linked to an organization to create teams."
            )

        # Check unique team_code and name
        existing_code = await self.repo.get_team_by_code(req.team_code, org_id)
        if existing_code is not None:
            raise ConflictError(f"Team with code '{req.team_code}' already exists.")

        existing_name = await self.repo.get_team_by_name(req.name, org_id)
        if existing_name is not None:
            raise ConflictError(f"Team with name '{req.name}' already exists.")

        # Validate caller authorization for initial member and lead assignment:
        # Creating an empty team requires 'teams.create' (verified at route dependency).
        # Supplying initial members or a team lead requires 'teams.manage_members'.
        has_initial_members = bool(req.member_user_ids and len(req.member_user_ids) > 0)
        has_lead = req.lead_user_id is not None
        if has_initial_members or has_lead:
            effective_perms = await self.ac_repo.get_effective_permissions(actor.id)
            if "teams.manage_members" not in effective_perms:
                raise PermissionDeniedError(
                    "User lacks required permission: 'teams.manage_members' for initial member or lead assignment."
                )

        # Validate initial members and lead if provided
        member_ids: list[UUID] = req.member_user_ids or []
        if len(member_ids) != len(set(member_ids)):
            raise ValidationError("Duplicate member user IDs specified in team creation.")

        if req.lead_user_id is not None and req.lead_user_id not in member_ids:
            raise ValidationError("Team lead must be a member of the team.")

        for uid in member_ids:
            user = await self.repo.get_user_in_organization(uid, org_id)
            if user is None:
                raise NotFoundError(f"User '{uid}' not found in this organization.")
            if user.status != "ACTIVE":
                raise ValidationError(
                    f"Only ACTIVE users can be added to teams (user '{user.full_name}' is '{user.status}')."
                )

        team = await self.repo.create_team(
            organization_id=org_id,
            team_code=req.team_code,
            name=req.name,
            description=req.description,
            status=req.status,
        )

        for uid in member_ids:
            role = "LEAD" if uid == req.lead_user_id else "MEMBER"
            await self.repo.add_team_membership(
                team_id=team.id,
                user_id=uid,
                membership_role=role,
            )

        if req.lead_user_id is not None:
            await self.repo.update_team(team, team_lead_user_id=req.lead_user_id)

        await self.repo.record_audit_log(
            event_code="TEAM_CREATED",
            actor_user_id=actor.id,
            target_type="team",
            target_id=team.id,
            metadata={
                "team_code": team.team_code,
                "name": team.name,
                "member_count": len(member_ids),
                "lead_user_id": str(req.lead_user_id) if req.lead_user_id else None,
            },
        )

        return await self.get_team_detail(actor, team.id)

    async def list_teams(
        self,
        actor: User,
        status: str | None = None,
        user_id: UUID | None = None,
        search: str | None = None,
    ) -> list[TeamOut]:
        """List operational teams for the caller's organization."""
        if actor.organization_id is None:
            return []

        if not await self._can_view_all_teams(actor):
            if user_id is not None and user_id != actor.id:
                raise PermissionDeniedError(
                    "You can only view teams that you belong to."
                )
            user_id = actor.id

        team_rows = await self.repo.list_teams(
            organization_id=actor.organization_id,
            status=status,
            user_id=user_id,
            search=search,
        )

        return [
            TeamOut(
                id=team.id,
                organization_id=team.organization_id,
                team_code=team.team_code,
                name=team.name,
                description=team.description,
                team_lead_user_id=team.team_lead_user_id,
                team_lead_name=lead_name,
                status=team.status,
                member_count=member_count,
                created_at=team.created_at,
                updated_at=team.updated_at,
            )
            for team, member_count, lead_name in team_rows
        ]

    async def get_team_detail(self, actor: User, team_id: UUID) -> TeamDetailOut:
        """Fetch detailed team information and member list."""
        team = await self.repo.get_team_by_id(team_id, organization_id=actor.organization_id)
        if team is None:
            raise NotFoundError("Team not found in this organization.")

        if not await self._can_view_all_teams(actor):
            membership = await self.repo.get_team_membership(team.id, actor.id)
            if membership is None:
                raise NotFoundError("Team not found in this organization.")

        memberships = await self.repo.get_team_memberships_with_users(team.id)

        lead_name = None
        member_outs = []
        for mem, u in memberships:
            if team.team_lead_user_id == u.id:
                lead_name = u.full_name
            member_outs.append(
                TeamMemberOut(
                    user_id=u.id,
                    user_code=u.user_code,
                    full_name=u.full_name,
                    email=u.email,
                    membership_role=mem.membership_role,
                    joined_at=mem.joined_at,
                )
            )

        return TeamDetailOut(
            id=team.id,
            organization_id=team.organization_id,
            team_code=team.team_code,
            name=team.name,
            description=team.description,
            team_lead_user_id=team.team_lead_user_id,
            team_lead_name=lead_name,
            status=team.status,
            member_count=len(member_outs),
            created_at=team.created_at,
            updated_at=team.updated_at,
            members=member_outs,
        )

    async def update_team(
        self, actor: User, team_id: UUID, req: TeamUpdateRequest
    ) -> TeamDetailOut:
        """Update mutable team attributes."""
        team = await self.repo.get_team_by_id(team_id, organization_id=actor.organization_id)
        if team is None:
            raise NotFoundError("Team not found in this organization.")

        if req.name is not None and req.name != team.name:
            existing = await self.repo.get_team_by_name(req.name, actor.organization_id)
            if existing is not None and existing.id != team.id:
                raise ConflictError(f"Team with name '{req.name}' already exists.")

        updates = req.model_dump(exclude_unset=True)
        if updates:
            await self.repo.update_team(team, **updates)
            await self.repo.record_audit_log(
                event_code="TEAM_UPDATED",
                actor_user_id=actor.id,
                target_type="team",
                target_id=team.id,
                metadata=updates,
            )

        return await self.get_team_detail(actor, team.id)

    async def update_team_status(
        self, actor: User, team_id: UUID, req: TeamStatusUpdateRequest
    ) -> TeamDetailOut:
        """Transition team operational status (ACTIVE, INACTIVE, ARCHIVED)."""
        team = await self.repo.get_team_by_id(team_id, organization_id=actor.organization_id)
        if team is None:
            raise NotFoundError("Team not found in this organization.")

        old_status = team.status
        await self.repo.update_team(team, status=req.status)

        await self.repo.record_audit_log(
            event_code="TEAM_STATUS_CHANGED",
            actor_user_id=actor.id,
            target_type="team",
            target_id=team.id,
            metadata={"old_status": old_status, "new_status": req.status},
        )

        return await self.get_team_detail(actor, team.id)

    # ── Membership & Lead Operations ─────────────────────────────────────────

    async def add_member(
        self, actor: User, team_id: UUID, req: TeamMemberAddRequest
    ) -> TeamDetailOut:
        """Add a member to the team and synchronize lead role if specified."""
        team = await self.repo.get_team_by_id(team_id, organization_id=actor.organization_id)
        if team is None:
            raise NotFoundError("Team not found in this organization.")

        # User must exist, belong to same org, and be ACTIVE
        user = await self.repo.get_user_in_organization(req.user_id, actor.organization_id)
        if user is None:
            raise NotFoundError("User not found in this organization.")
        if user.status != "ACTIVE":
            raise ValidationError(
                f"Only ACTIVE users can be added to teams (user is '{user.status}')."
            )

        # Check existing membership
        existing = await self.repo.get_team_membership(team.id, user.id)
        if existing is not None:
            raise ConflictError(f"User '{user.full_name}' is already a member of this team.")

        # If designated as LEAD, demote previous lead and synchronize team.team_lead_user_id
        if req.membership_role == "LEAD":
            await self.repo.clear_previous_lead_role(team.id)
            await self.repo.update_team(team, team_lead_user_id=user.id)

        await self.repo.add_team_membership(
            team_id=team.id,
            user_id=user.id,
            membership_role=req.membership_role,
        )

        await self.repo.record_audit_log(
            event_code="TEAM_MEMBER_ADDED",
            actor_user_id=actor.id,
            target_type="team",
            target_id=team.id,
            metadata={"user_id": str(user.id), "membership_role": req.membership_role},
        )

        return await self.get_team_detail(actor, team.id)

    async def remove_member(self, actor: User, team_id: UUID, user_id: UUID) -> dict[str, str]:
        """Remove a member from the team, synchronizing lead designation if applicable."""
        team = await self.repo.get_team_by_id(team_id, organization_id=actor.organization_id)
        if team is None:
            raise NotFoundError("Team not found in this organization.")

        removed = await self.repo.remove_team_membership(team.id, user_id)
        if not removed:
            raise NotFoundError("User is not a member of this team.")

        # If the member was the team lead, clear team_lead_user_id
        if team.team_lead_user_id == user_id:
            await self.repo.update_team(team, team_lead_user_id=None)

        await self.repo.record_audit_log(
            event_code="TEAM_MEMBER_REMOVED",
            actor_user_id=actor.id,
            target_type="team",
            target_id=team.id,
            metadata={"user_id": str(user_id)},
        )

        return {"status": "removed"}

    async def set_team_lead(
        self, actor: User, team_id: UUID, req: TeamLeadSetRequest
    ) -> TeamDetailOut:
        """Assign or clear the designated team lead, ensuring transactional lead synchronization."""
        team = await self.repo.get_team_by_id(team_id, organization_id=actor.organization_id)
        if team is None:
            raise NotFoundError("Team not found in this organization.")

        # Always clear any previous LEAD role in team_memberships
        await self.repo.clear_previous_lead_role(team.id)

        if req.user_id is not None:
            # Lead must be an existing member of the team!
            membership = await self.repo.get_team_membership(team.id, req.user_id)
            if membership is None:
                raise ValidationError("Team lead must be an existing member of the team.")

            await self.repo.update_membership_role(team.id, req.user_id, "LEAD")
            await self.repo.update_team(team, team_lead_user_id=req.user_id)
        else:
            await self.repo.update_team(team, team_lead_user_id=None)

        await self.repo.record_audit_log(
            event_code="TEAM_LEAD_CHANGED",
            actor_user_id=actor.id,
            target_type="team",
            target_id=team.id,
            metadata={"new_lead_user_id": str(req.user_id) if req.user_id else None},
        )

        return await self.get_team_detail(actor, team.id)
