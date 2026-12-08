"""Database repository for identity, setup, authentication, and organization data."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.exc import OperationalError

from app.core.exceptions import ConflictError
from app.modules.identity.models import (
    AuditLog,
    AuthIdentity,
    InstallationSetup,
    Organization,
    OrganizationSetting,
    User,
    UserSession,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


class IdentityRepository:
    """Data access repository for Identity and Setup entities."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── Installation setup ───────────────────────────────────────────────────

    async def get_installation_setup(self) -> InstallationSetup | None:
        """Fetch the installation setup singleton row."""
        stmt = select(InstallationSetup).where(InstallationSetup.singleton.is_(True))
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_installation_setup_for_update(self) -> InstallationSetup:
        """Fetch the installation setup singleton with an exclusive row lock (NOWAIT).

        Raises ConflictError if another transaction concurrently holds the lock.
        """
        stmt = (
            select(InstallationSetup)
            .where(InstallationSetup.singleton.is_(True))
            .with_for_update(nowait=True)
        )
        try:
            res = await self.session.execute(stmt)
            setup = res.scalar_one_or_none()
            if setup is None:
                raise ConflictError("Installation setup row missing.")
            return setup
        except OperationalError as exc:
            raise ConflictError(
                "Another setup registration is currently in progress. Please retry."
            ) from exc

    # ── User & Auth ──────────────────────────────────────────────────────────

    async def get_user_by_normalized_email(self, normalized_email: str) -> User | None:
        """Find user by normalized email."""
        stmt = select(User).where(User.normalized_email == normalized_email)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_user_by_id(self, user_id: UUID) -> User | None:
        """Find user by ID."""
        stmt = select(User).where(User.id == user_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def create_user(
        self,
        full_name: str,
        email: str,
        normalized_email: str,
        status: str,
        organization_id: UUID | None = None,
    ) -> User:
        """Create and add a new user entity."""
        user = User(
            full_name=full_name,
            email=email,
            normalized_email=normalized_email,
            status=status,
            organization_id=organization_id,
        )
        self.session.add(user)
        await self.session.flush()
        return user

    async def create_auth_identity(
        self,
        user_id: UUID,
        password_hash: str,
        provider: str = "LOCAL",
    ) -> AuthIdentity:
        """Create and add a new authentication identity."""
        identity = AuthIdentity(
            user_id=user_id,
            password_hash=password_hash,
            provider=provider,
        )
        self.session.add(identity)
        await self.session.flush()
        return identity

    async def get_auth_identity(
        self,
        user_id: UUID,
        provider: str = "LOCAL",
    ) -> AuthIdentity | None:
        """Fetch local auth identity for a user."""
        stmt = select(AuthIdentity).where(
            AuthIdentity.user_id == user_id,
            AuthIdentity.provider == provider,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def update_auth_identity_password(
        self,
        user_id: UUID,
        new_password_hash: str,
        provider: str = "LOCAL",
    ) -> None:
        """Update password hash for local identity."""
        stmt = (
            update(AuthIdentity)
            .where(AuthIdentity.user_id == user_id, AuthIdentity.provider == provider)
            .values(password_hash=new_password_hash)
        )
        await self.session.execute(stmt)

    async def update_user_last_login(self, user_id: UUID) -> None:
        """Update last login timestamp for user."""
        stmt = (
            update(User).where(User.id == user_id).values(last_login_at=datetime.now(timezone.utc))
        )
        await self.session.execute(stmt)

    # ── Sessions ─────────────────────────────────────────────────────────────

    async def create_session(
        self,
        user_id: UUID,
        refresh_token_hash: str,
        expires_at: datetime,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> UserSession:
        """Create a new user refresh session."""
        session_obj = UserSession(
            user_id=user_id,
            refresh_token_hash=refresh_token_hash,
            expires_at=expires_at,
            ip_address=ip_address,
            user_agent=user_agent,
            last_seen_at=datetime.now(timezone.utc),
        )
        self.session.add(session_obj)
        await self.session.flush()
        return session_obj

    async def get_session_by_token_hash(self, token_hash: str) -> UserSession | None:
        """Look up user session by refresh token hash."""
        stmt = select(UserSession).where(UserSession.refresh_token_hash == token_hash)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def revoke_session(self, session_id: UUID) -> None:
        """Mark a specific session as revoked."""
        stmt = (
            update(UserSession)
            .where(UserSession.id == session_id)
            .values(revoked_at=datetime.now(timezone.utc))
        )
        await self.session.execute(stmt)

    async def revoke_all_user_sessions(self, user_id: UUID) -> None:
        """Revoke all sessions for a user (e.g. on token reuse or password change)."""
        stmt = (
            update(UserSession)
            .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(timezone.utc))
        )
        await self.session.execute(stmt)

    # ── Organization & Settings ──────────────────────────────────────────────

    async def create_organization(
        self,
        name: str,
        industry: str,
        country_code: str,
        created_by_user_id: UUID,
        organization_type: str = "Company",
        timezone_str: str = "Asia/Kolkata",
        currency_code: str = "INR",
        estimated_team_size_range: str | None = None,
        organization_age_years: int | None = None,
        website: str | None = None,
        address: str | None = None,
    ) -> Organization:
        """Create a new organization."""
        org = Organization(
            name=name,
            industry=industry,
            country_code=country_code,
            created_by_user_id=created_by_user_id,
            organization_type=organization_type,
            timezone=timezone_str,
            currency_code=currency_code,
            estimated_team_size_range=estimated_team_size_range,
            organization_age_years=organization_age_years,
            website=website,
            address=address,
            status="ACTIVE",
        )
        self.session.add(org)
        await self.session.flush()
        return org

    async def create_organization_settings(
        self,
        organization_id: UUID,
        mandatory_site_for_assets: bool = False,
        only_allow_leaf_locations: bool = False,
        allow_unassigned_members_to_contribute_to_work_order: bool = False,
        working_days: list[int] | None = None,
        default_work_order_priority: str = "MEDIUM",
        require_work_order_approval: bool = False,
        settings_json: dict[str, Any] | None = None,
    ) -> OrganizationSetting:
        """Create organization operational settings."""
        settings = OrganizationSetting(
            organization_id=organization_id,
            mandatory_site_for_assets=mandatory_site_for_assets,
            only_allow_leaf_locations=only_allow_leaf_locations,
            allow_unassigned_members_to_contribute_to_work_order=allow_unassigned_members_to_contribute_to_work_order,
            working_days=working_days if working_days is not None else [1, 2, 3, 4, 5],
            default_work_order_priority=default_work_order_priority,
            require_work_order_approval=require_work_order_approval,
            settings_json=settings_json or {},
        )
        self.session.add(settings)
        await self.session.flush()
        return settings

    async def get_organization(self, org_id: UUID) -> Organization | None:
        """Fetch organization by ID."""
        stmt = select(Organization).where(Organization.id == org_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_organization_settings(self, org_id: UUID) -> OrganizationSetting | None:
        """Fetch organization settings by organization ID."""
        stmt = select(OrganizationSetting).where(OrganizationSetting.organization_id == org_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    # ── Audit log ────────────────────────────────────────────────────────────

    async def append_audit_log(
        self,
        event_code: str,
        actor_user_id: UUID | None = None,
        target_type: str | None = None,
        target_id: UUID | None = None,
        source_ip: str | None = None,
        user_agent: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> AuditLog:
        """Append an immutable entry to core.audit_logs."""
        log = AuditLog(
            event_code=event_code,
            actor_user_id=actor_user_id,
            target_type=target_type,
            target_id=target_id,
            source_ip=source_ip,
            user_agent=user_agent,
            metadata_=metadata or {},
        )
        self.session.add(log)
        return log
