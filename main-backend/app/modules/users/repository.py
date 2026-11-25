"""Database repository for User Management and Invitation operations."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import distinct, func, or_, select, update

from app.events.models import OutboxEvent
from app.modules.access_control.models import Role, UserRole
from app.modules.identity.models import (
    AuditLog,
    Department,
    EmailChangeVerification,
    Organization,
    User,
    UserInvitation,
    UserSession,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


class UserRepository:
    """Data access layer for users, invitations, and session revocations."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_user_by_id(
        self, user_id: UUID, organization_id: UUID | None = None
    ) -> User | None:
        """Fetch user by ID, optionally scoped to an organization."""
        stmt = select(User).where(User.id == user_id)
        if organization_id is not None:
            stmt = stmt.where(User.organization_id == organization_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_user_by_identifier(
        self, identifier: str, organization_id: UUID | None = None
    ) -> User | None:
        """Fetch user by UUID string or human-readable user_code (e.g. USR-000001)."""
        clean_id = str(identifier).strip()
        try:
            parsed_uuid = UUID(clean_id)
            user = await self.get_user_by_id(parsed_uuid, organization_id=organization_id)
            if user is not None:
                return user
        except ValueError:
            pass

        stmt = select(User).where(func.upper(User.user_code) == clean_id.upper())
        if organization_id is not None:
            stmt = stmt.where(User.organization_id == organization_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_user_by_normalized_email(self, normalized_email: str) -> User | None:
        """Find user by normalized email."""
        stmt = select(User).where(User.normalized_email == normalized_email)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_users(
        self,
        organization_id: UUID,
        department_id: UUID | None = None,
        status: str | None = None,
        role_code: str | None = None,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[tuple[User, list[str]]], int]:
        """List users for an organization with optional filtering and pagination."""
        base_query = select(User).where(User.organization_id == organization_id)

        if department_id is not None:
            base_query = base_query.where(User.department_id == department_id)
        if status is not None:
            base_query = base_query.where(User.status == status)
        if search:
            term = f"%{search.strip()}%"
            base_query = base_query.where(
                or_(
                    User.full_name.ilike(term),
                    User.email.ilike(term),
                    User.user_code.ilike(term),
                )
            )
        if role_code:
            base_query = (
                base_query.join(UserRole, User.id == UserRole.user_id)
                .join(Role, UserRole.role_id == Role.id)
                .where(Role.code == role_code.upper())
            )

        # Count total
        count_stmt = select(func.count()).select_from(base_query.subquery())
        total = (await self.session.execute(count_stmt)).scalar_one() or 0

        # Query paginated users
        paged_stmt = base_query.order_by(User.created_at.desc()).limit(limit).offset(offset)
        users = list((await self.session.execute(paged_stmt)).scalars().all())

        # Fetch roles for all listed users
        if not users:
            return [], total

        user_ids = [u.id for u in users]
        roles_stmt = (
            select(UserRole.user_id, Role.code)
            .join(Role, UserRole.role_id == Role.id)
            .where(UserRole.user_id.in_(user_ids), Role.is_active.is_(True))
        )
        roles_res = await self.session.execute(roles_stmt)
        roles_map: dict[UUID, list[str]] = {uid: [] for uid in user_ids}
        for uid, rcode in roles_res.all():
            roles_map[uid].append(rcode)

        result = [(u, roles_map.get(u.id, [])) for u in users]
        return result, total

    async def create_invited_user(
        self,
        organization_id: UUID,
        full_name: str,
        email: str,
        normalized_email: str,
        department_id: UUID | None = None,
        mobile_number: str | None = None,
        employee_id: str | None = None,
    ) -> User:
        """Create a user record with status INVITED."""
        user = User(
            organization_id=organization_id,
            full_name=full_name,
            email=email,
            normalized_email=normalized_email,
            department_id=department_id,
            mobile_number=mobile_number,
            employee_id=employee_id,
            status="INVITED",
        )
        self.session.add(user)
        await self.session.flush()
        return user

    async def update_user(self, user: User, **kwargs: Any) -> User:
        """Update user record fields."""
        for key, value in kwargs.items():
            if hasattr(user, key):
                setattr(user, key, value)
        user.updated_at = datetime.now(timezone.utc)
        await self.session.flush()
        return user

    async def revoke_all_user_sessions(self, user_id: UUID) -> None:
        """Revoke all active sessions for a user (called when suspended or disabled)."""
        now = datetime.now(timezone.utc)
        stmt = (
            update(UserSession)
            .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await self.session.execute(stmt)

    async def lock_organization(self, organization_id: UUID) -> Organization | None:
        """Acquire an exclusive row lock on the organization record to serialize critical administrative changes."""
        stmt = (
            select(Organization)
            .where(Organization.id == organization_id)
            .with_for_update()
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def count_active_organization_admins(self, organization_id: UUID) -> int:
        """Authoritative count of active users holding the built-in ADMIN role within an organization.

        Excludes pending invitations, suspended/disabled accounts, and custom roles.
        """
        stmt = (
            select(func.count(distinct(UserRole.user_id)))
            .join(Role, UserRole.role_id == Role.id)
            .join(User, UserRole.user_id == User.id)
            .where(
                User.organization_id == organization_id,
                User.status == "ACTIVE",
                Role.code == "ADMIN",
                Role.is_system.is_(True),
                Role.is_active.is_(True),
            )
        )
        res = await self.session.execute(stmt)
        return int(res.scalar_one() or 0)

    async def get_active_admin_count(self, organization_id: UUID | None = None) -> int:
        """Count users with status ACTIVE who hold the built-in ADMIN role."""
        if organization_id is not None:
            return await self.count_active_organization_admins(organization_id)
        stmt = (
            select(func.count(distinct(UserRole.user_id)))
            .join(Role, UserRole.role_id == Role.id)
            .join(User, UserRole.user_id == User.id)
            .where(
                User.status == "ACTIVE",
                Role.code == "ADMIN",
                Role.is_system.is_(True),
                Role.is_active.is_(True),
            )
        )
        res = await self.session.execute(stmt)
        return int(res.scalar_one() or 0)

    # ── Invitations ──────────────────────────────────────────────────────────

    async def create_invitation(
        self,
        organization_id: UUID,
        user_id: UUID,
        invited_by_user_id: UUID,
        token_hash: str,
        expires_at: datetime,
    ) -> UserInvitation:
        """Store an invitation record with hashed token."""
        invitation = UserInvitation(
            organization_id=organization_id,
            user_id=user_id,
            invited_by_user_id=invited_by_user_id,
            token_hash=token_hash,
            status="PENDING",
            expires_at=expires_at,
        )
        self.session.add(invitation)
        await self.session.flush()
        return invitation

    async def get_invitation_by_id(
        self, invitation_id: UUID, organization_id: UUID | None = None
    ) -> UserInvitation | None:
        """Fetch invitation by ID."""
        stmt = select(UserInvitation).where(UserInvitation.id == invitation_id)
        if organization_id is not None:
            stmt = stmt.where(UserInvitation.organization_id == organization_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_invitation_by_token_hash(self, token_hash: str) -> UserInvitation | None:
        """Fetch invitation by token SHA-256 hash."""
        stmt = select(UserInvitation).where(UserInvitation.token_hash == token_hash)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def list_invitations(
        self, organization_id: UUID, status: str | None = None
    ) -> list[UserInvitation]:
        """List invitations for an organization."""
        stmt = (
            select(UserInvitation)
            .where(UserInvitation.organization_id == organization_id)
            .order_by(UserInvitation.created_at.desc())
        )
        if status is not None:
            stmt = stmt.where(UserInvitation.status == status)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def update_invitation(self, invitation: UserInvitation, **kwargs: Any) -> UserInvitation:
        """Update invitation attributes."""
        for key, value in kwargs.items():
            if hasattr(invitation, key):
                setattr(invitation, key, value)
        await self.session.flush()
        return invitation

    async def get_user_role_names(self, user_id: UUID) -> list[str]:
        """Fetch active role names assigned to a user."""
        stmt = (
            select(Role.name)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id, Role.is_active.is_(True))
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def has_newer_invitation_for_user(self, user_id: UUID, created_at: datetime) -> bool:
        """Check whether a more recent invitation exists for the user."""
        stmt = select(func.count(UserInvitation.id)).where(
            UserInvitation.user_id == user_id,
            UserInvitation.created_at > created_at,
        )
        res = await self.session.execute(stmt)
        return int(res.scalar_one() or 0) > 0

    async def get_outbox_event_by_aggregate(
        self, aggregate_type: str, aggregate_id: str
    ) -> OutboxEvent | None:
        """Fetch the most recent outbox event record for an aggregate."""
        stmt = (
            select(OutboxEvent)
            .where(
                OutboxEvent.aggregate_type == aggregate_type,
                OutboxEvent.aggregate_id == aggregate_id,
            )
            .order_by(OutboxEvent.created_at.desc())
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def get_department(self, department_id: UUID, organization_id: UUID) -> Department | None:
        """Check if a department exists and belongs to the given organization."""
        stmt = select(Department).where(
            Department.id == department_id,
            Department.organization_id == organization_id,
        )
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

    async def get_user_by_employee_id(
        self,
        organization_id: UUID,
        employee_id: str,
        exclude_user_id: UUID | None = None,
    ) -> User | None:
        """Fetch user by employee_id within an organization."""
        stmt = select(User).where(
            User.organization_id == organization_id,
            func.lower(User.employee_id) == employee_id.strip().lower(),
        )
        if exclude_user_id is not None:
            stmt = stmt.where(User.id != exclude_user_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def create_email_change_verification(
        self,
        user_id: UUID,
        new_email: str,
        new_normalized_email: str,
        token_hash: str,
        expires_at: datetime,
    ) -> EmailChangeVerification:
        """Create pending email change verification record."""
        verification = EmailChangeVerification(
            user_id=user_id,
            new_email=new_email,
            new_normalized_email=new_normalized_email,
            token_hash=token_hash,
            status="PENDING",
            expires_at=expires_at,
        )
        self.session.add(verification)
        await self.session.flush()
        return verification

    async def get_pending_email_change_by_user(
        self, user_id: UUID
    ) -> EmailChangeVerification | None:
        """Get latest active pending email change for user."""
        stmt = (
            select(EmailChangeVerification)
            .where(
                EmailChangeVerification.user_id == user_id,
                EmailChangeVerification.status == "PENDING",
            )
            .order_by(EmailChangeVerification.created_at.desc())
        )
        res = await self.session.execute(stmt)
        return res.scalars().first()

    async def get_email_change_by_token_hash(
        self, token_hash: str
    ) -> EmailChangeVerification | None:
        """Fetch email change verification by token hash."""
        stmt = select(EmailChangeVerification).where(
            EmailChangeVerification.token_hash == token_hash
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def supersede_pending_email_changes(self, user_id: UUID) -> None:
        """Mark any existing pending email changes for user as SUPERSEDED."""
        stmt = (
            update(EmailChangeVerification)
            .where(
                EmailChangeVerification.user_id == user_id,
                EmailChangeVerification.status == "PENDING",
            )
            .values(status="SUPERSEDED")
        )
        await self.session.execute(stmt)

    async def is_normalized_email_pending_for_another_user(
        self, normalized_email: str, exclude_user_id: UUID
    ) -> bool:
        """Check if an email is already claimed in a pending verification by another user."""
        stmt = select(func.count(EmailChangeVerification.id)).where(
            EmailChangeVerification.new_normalized_email == normalized_email,
            EmailChangeVerification.status == "PENDING",
            EmailChangeVerification.user_id != exclude_user_id,
            EmailChangeVerification.expires_at > datetime.now(timezone.utc),
        )
        res = await self.session.execute(stmt)
        return (res.scalar() or 0) > 0
