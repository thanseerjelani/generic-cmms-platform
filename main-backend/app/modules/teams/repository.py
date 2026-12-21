"""Database repository for Team Management and Memberships."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import func, or_, select, update

from app.modules.identity.models import (
    AuditLog,
    Team,
    TeamExternalMember,
    TeamMembership,
    User,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


class TeamRepository:
    """Data access layer for teams, memberships, and lead assignments."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_team_by_id(
        self, team_id: UUID, organization_id: UUID | None = None
    ) -> Team | None:
        """Fetch team by ID."""
        stmt = select(Team).where(Team.id == team_id)
        if organization_id is not None:
            stmt = stmt.where(Team.organization_id == organization_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_team_by_code(self, team_code: str, organization_id: UUID) -> Team | None:
        """Find team by unique code within organization."""
        stmt = select(Team).where(
            Team.team_code == team_code, Team.organization_id == organization_id
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_team_by_name(self, name: str, organization_id: UUID) -> Team | None:
        """Find team by name within organization."""
        stmt = select(Team).where(Team.name == name, Team.organization_id == organization_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_teams(
        self,
        organization_id: UUID,
        status: str | None = None,
        user_id: UUID | None = None,
        search: str | None = None,
    ) -> list[tuple[Team, int, str | None]]:
        """List teams with member count and team lead name."""
        # Query teams with member count
        member_count_subq = (
            select(
                TeamMembership.team_id,
                func.count(TeamMembership.user_id).label("member_count"),
            )
            .group_by(TeamMembership.team_id)
            .subquery()
        )
        ext_count_subq = (
            select(
                TeamExternalMember.team_id,
                func.count(TeamExternalMember.id).label("ext_count"),
            )
            .group_by(TeamExternalMember.team_id)
            .subquery()
        )
        ext_lead_subq = (
            select(
                TeamExternalMember.team_id,
                func.min(TeamExternalMember.full_name).label("ext_lead_name"),
            )
            .where(TeamExternalMember.role_label == "LEAD")
            .group_by(TeamExternalMember.team_id)
            .subquery()
        )

        stmt = (
            select(
                Team,
                (
                    func.coalesce(member_count_subq.c.member_count, 0)
                    + func.coalesce(ext_count_subq.c.ext_count, 0)
                ).label("member_count"),
                func.coalesce(User.full_name, ext_lead_subq.c.ext_lead_name).label("lead_name"),
            )
            .outerjoin(member_count_subq, Team.id == member_count_subq.c.team_id)
            .outerjoin(ext_count_subq, Team.id == ext_count_subq.c.team_id)
            .outerjoin(ext_lead_subq, Team.id == ext_lead_subq.c.team_id)
            .outerjoin(User, Team.team_lead_user_id == User.id)
            .where(Team.organization_id == organization_id)
        )

        if status is not None:
            stmt = stmt.where(Team.status == status)
        if user_id is not None:
            user_mem_subq = (
                select(TeamMembership.team_id)
                .where(TeamMembership.user_id == user_id)
                .subquery()
            )
            stmt = stmt.join(user_mem_subq, Team.id == user_mem_subq.c.team_id)
        if search:
            term = f"%{search.strip()}%"
            stmt = stmt.where(or_(Team.name.ilike(term), Team.team_code.ilike(term)))

        stmt = stmt.order_by(Team.created_at.desc())
        res = await self.session.execute(stmt)
        return list(res.all())

    async def create_team(
        self,
        organization_id: UUID,
        team_code: str,
        name: str,
        description: str | None = None,
        team_type: str = "INTERNAL",
        status: str = "ACTIVE",
    ) -> Team:
        """Create and persist a new team entity."""
        team = Team(
            organization_id=organization_id,
            team_code=team_code,
            name=name,
            description=description,
            team_type=team_type,
            status=status,
        )
        self.session.add(team)
        await self.session.flush()
        return team

    async def update_team(self, team: Team, **kwargs: Any) -> Team:
        """Update team attributes."""
        for key, value in kwargs.items():
            if hasattr(team, key):
                setattr(team, key, value)
        team.updated_at = datetime.now(timezone.utc)
        await self.session.flush()
        return team

    # ── Memberships & Leads ──────────────────────────────────────────────────

    async def get_team_memberships_with_users(
        self, team_id: UUID
    ) -> list[tuple[TeamMembership, User]]:
        """Fetch all memberships of a team along with user records."""
        stmt = (
            select(TeamMembership, User)
            .join(User, TeamMembership.user_id == User.id)
            .where(TeamMembership.team_id == team_id)
            .order_by(TeamMembership.joined_at.asc())
        )
        res = await self.session.execute(stmt)
        return list(res.all())

    async def get_team_membership(self, team_id: UUID, user_id: UUID) -> TeamMembership | None:
        """Fetch a specific membership record."""
        stmt = select(TeamMembership).where(
            TeamMembership.team_id == team_id, TeamMembership.user_id == user_id
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def add_team_membership(
        self, team_id: UUID, user_id: UUID, membership_role: str = "MEMBER"
    ) -> TeamMembership:
        """Add a member to a team."""
        membership = TeamMembership(
            team_id=team_id,
            user_id=user_id,
            membership_role=membership_role,
        )
        self.session.add(membership)
        await self.session.flush()
        return membership

    async def remove_team_membership(self, team_id: UUID, user_id: UUID) -> bool:
        """Remove a member from a team."""
        membership = await self.get_team_membership(team_id, user_id)
        if membership is not None:
            await self.session.delete(membership)
            await self.session.flush()
            return True
        return False

    async def update_membership_role(
        self, team_id: UUID, user_id: UUID, membership_role: str
    ) -> None:
        """Update the membership role (LEAD, SUPERVISOR, MEMBER) of a member."""
        stmt = (
            update(TeamMembership)
            .where(TeamMembership.team_id == team_id, TeamMembership.user_id == user_id)
            .values(membership_role=membership_role)
        )
        await self.session.execute(stmt)

    async def clear_previous_lead_role(self, team_id: UUID) -> None:
        """Demote any existing LEAD in team_memberships to MEMBER."""
        stmt = (
            update(TeamMembership)
            .where(TeamMembership.team_id == team_id, TeamMembership.membership_role == "LEAD")
            .values(membership_role="MEMBER")
        )
        await self.session.execute(stmt)

    async def get_external_members(self, team_id: UUID) -> list[TeamExternalMember]:
        """Fetch all external members of an EXTERNAL team."""
        stmt = (
            select(TeamExternalMember)
            .where(TeamExternalMember.team_id == team_id)
            .order_by(TeamExternalMember.created_at.asc())
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def add_external_member(
        self,
        team_id: UUID,
        full_name: str,
        role_label: str = "MEMBER",
    ) -> TeamExternalMember:
        """Add an external (non-login) member to an EXTERNAL team."""
        member = TeamExternalMember(
            team_id=team_id,
            full_name=full_name,
            role_label=role_label,
        )
        self.session.add(member)
        await self.session.flush()
        return member

    async def remove_external_member(self, team_id: UUID, member_id: UUID) -> bool:
        """Remove an external member from an EXTERNAL team."""
        stmt = select(TeamExternalMember).where(
            TeamExternalMember.team_id == team_id,
            TeamExternalMember.id == member_id,
        )
        member = (await self.session.execute(stmt)).scalar_one_or_none()
        if member is not None:
            await self.session.delete(member)
            await self.session.flush()
            return True
        return False

    async def update_external_member(
        self,
        team_id: UUID,
        member_id: UUID,
        *,
        full_name: str | None = None,
        role_label: str | None = None,
    ) -> TeamExternalMember | None:
        """Update an external member's display name or role in an EXTERNAL team."""
        stmt = select(TeamExternalMember).where(
            TeamExternalMember.team_id == team_id,
            TeamExternalMember.id == member_id,
        )
        member = (await self.session.execute(stmt)).scalar_one_or_none()
        if member is None:
            return None
        if full_name is not None:
            member.full_name = full_name
        if role_label is not None:
            member.role_label = role_label
        await self.session.flush()
        return member

    async def get_user_in_organization(self, user_id: UUID, organization_id: UUID) -> User | None:
        """Fetch user by ID ensuring matching organization."""
        stmt = select(User).where(User.id == user_id, User.organization_id == organization_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def record_audit_log(
        self,
        event_code: str,
        actor_user_id: UUID | None,
        target_type: str | None = None,
        target_id: UUID | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> AuditLog:
        """Record an audit trail event."""
        log = AuditLog(
            event_code=event_code,
            actor_user_id=actor_user_id,
            target_type=target_type,
            target_id=target_id,
            metadata_=metadata or {},
        )
        self.session.add(log)
        return log
