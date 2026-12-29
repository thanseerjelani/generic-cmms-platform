"""Recipient resolution helpers for organization-scoped CMMS notifications."""

from __future__ import annotations

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.access_control.models import Permission, Role, RolePermission, UserRole
from app.modules.identity.models import Team, TeamMembership, User

GOVERNANCE_ROLE_CODES: tuple[str, ...] = ("ADMIN", "MANAGER", "SUPERVISOR")


async def resolve_role_user_ids(
    session: AsyncSession,
    organization_id: UUID,
    *,
    role_codes: Sequence[str] = GOVERNANCE_ROLE_CODES,
) -> list[UUID]:
    """Return active user IDs in ``organization_id`` holding any of ``role_codes``."""
    stmt = (
        select(User.id)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .where(
            User.organization_id == organization_id,
            User.status == "ACTIVE",
            Role.code.in_(tuple(role_codes)),
        )
        .distinct()
    )
    rows = (await session.execute(stmt)).scalars().all()
    return list(rows)


async def resolve_permission_user_ids(
    session: AsyncSession,
    organization_id: UUID,
    permission_code: str,
) -> list[UUID]:
    """Return active organization users who hold ``permission_code`` through any active role."""
    stmt = (
        select(User.id)
        .join(UserRole, UserRole.user_id == User.id)
        .join(Role, Role.id == UserRole.role_id)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .join(Permission, Permission.id == RolePermission.permission_id)
        .where(
            User.organization_id == organization_id,
            User.status == "ACTIVE",
            Role.is_active.is_(True),
            Permission.code == permission_code,
        )
        .distinct()
    )
    rows = (await session.execute(stmt)).scalars().all()
    return list(rows)


async def resolve_assignee_user_ids(
    session: AsyncSession,
    organization_id: UUID,
    *,
    assignee_type: str | None,
    user_id: UUID | None = None,
    team_id: UUID | None = None,
) -> list[UUID]:
    """Return active user IDs for a USER or TEAM assignee within ``organization_id``."""
    if not assignee_type:
        return []

    normalized = assignee_type.upper()
    if normalized == "USER" and user_id is not None:
        stmt = select(User.id).where(
            User.id == user_id,
            User.organization_id == organization_id,
            User.status == "ACTIVE",
        )
        found = (await session.execute(stmt)).scalar_one_or_none()
        return [found] if found is not None else []

    if normalized == "TEAM" and team_id is not None:
        stmt = (
            select(User.id)
            .join(TeamMembership, TeamMembership.user_id == User.id)
            .join(Team, Team.id == TeamMembership.team_id)
            .where(
                Team.id == team_id,
                Team.organization_id == organization_id,
                Team.status == "ACTIVE",
                User.organization_id == organization_id,
                User.status == "ACTIVE",
            )
            .distinct()
        )
        rows = (await session.execute(stmt)).scalars().all()
        return list(rows)

    return []


async def resolve_notification_recipients(
    session: AsyncSession,
    organization_id: UUID,
    *,
    include_governance: bool = True,
    role_codes: Sequence[str] = GOVERNANCE_ROLE_CODES,
    assignee_type: str | None = None,
    assignee_user_id: UUID | None = None,
    assignee_team_id: UUID | None = None,
    extra_user_ids: Sequence[UUID] = (),
    exclude_user_id: UUID | None = None,
) -> list[UUID]:
    """Resolve deduplicated recipient user IDs for a CMMS notification event."""
    ordered: list[UUID] = []
    seen: set[UUID] = set()

    def _add(uid: UUID) -> None:
        if exclude_user_id is not None and uid == exclude_user_id:
            return
        if uid not in seen:
            seen.add(uid)
            ordered.append(uid)

    if include_governance:
        for uid in await resolve_role_user_ids(
            session, organization_id, role_codes=role_codes
        ):
            _add(uid)

    if assignee_type:
        for uid in await resolve_assignee_user_ids(
            session,
            organization_id,
            assignee_type=assignee_type,
            user_id=assignee_user_id,
            team_id=assignee_team_id,
        ):
            _add(uid)

    for uid in extra_user_ids:
        _add(uid)

    return ordered
