"""Identity, setup, and authentication service layer."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING
from uuid import UUID

from app.core.exceptions import (
    AuthenticationError,
    BootstrapClosedError,
    ConflictError,
    NotFoundError,
    SetupStateError,
    ValidationError,
)
from app.core.security import (
    encode_access_token,
    encode_setup_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.core.validators import EmailNormalizer
from app.events.outbox import enqueue_outbox_event
from app.events.schemas import (
    EventEnvelope,
    OrganizationSetupCompletedV2Payload,
    UserWelcomeV2Payload,
)
from app.modules.access_control.repository import AccessControlRepository
from app.modules.access_control.schemas import RoleOut
from app.modules.identity.models import InstallationSetup, User
from app.modules.identity.repository import IdentityRepository
from app.modules.identity.schemas import (
    AdminRegisterRequest,
    ChangePasswordRequest,
    LoginRequest,
    MeResponse,
    OrganizationOut,
    OrgSettingsOut,
    OrgSettingsUpdateRequest,
    OrgSetupRequest,
    OrgUpdateRequest,
    RefreshResponse,
    SetupResumeRequest,
    SetupStatusResponse,
    SetupTokenResponse,
    TokenResponse,
    UserOut,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from app.core.config import Settings


class IdentityService:
    """Business logic coordinator for identity, auth, and setup workflows."""

    def __init__(self, session: AsyncSession, settings: Settings) -> None:
        self.session = session
        self.settings = settings
        self.repo = IdentityRepository(session)
        self.access_repo = AccessControlRepository(session)

    # ── Setup ─────────────────────────────────────────────────────────────────

    async def get_setup_status(self) -> SetupStatusResponse:
        """Return the current installation setup status."""
        setup = await self.repo.get_installation_setup()
        state = setup.state if setup else "NOT_STARTED"
        return SetupStatusResponse(
            state=state,
            bootstrap_open=(state == "NOT_STARTED"),
        )

    async def register_admin(
        self,
        req: AdminRegisterRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SetupTokenResponse:
        """Register the initial Administrator during bootstrap.

        Enforces exclusive locking on installation_setup (NOWAIT) and transitions
        state to ADMIN_CREATED atomically.
        """
        setup = await self.repo.get_installation_setup_for_update()
        if setup.state != "NOT_STARTED":
            raise BootstrapClosedError(
                "Bootstrap registration has already been completed or initiated."
            )

        display_email, normalized_email = EmailNormalizer.normalize(req.email)
        existing = await self.repo.get_user_by_normalized_email(normalized_email)
        if existing is not None:
            raise ConflictError("An account with this email address already exists.")

        password_hash = hash_password(req.password)

        # 1. Create user in SETUP_PENDING status (no organization)
        user = await self.repo.create_user(
            full_name=req.full_name,
            email=display_email,
            normalized_email=normalized_email,
            status="SETUP_PENDING",
            organization_id=None,
        )

        # 2. Create local auth identity
        await self.repo.create_auth_identity(
            user_id=user.id,
            password_hash=password_hash,
            provider="LOCAL",
        )

        # 3. Assign ADMIN role
        admin_role = await self.access_repo.get_role_by_code("ADMIN")
        if admin_role is None:
            raise ConflictError("Built-in ADMIN role is not seeded.")
        await self.access_repo.assign_role(
            user_id=user.id,
            role_id=admin_role.id,
            assigned_by_user_id=user.id,
        )

        # 4. Advance installation setup state to ADMIN_CREATED
        setup.state = "ADMIN_CREATED"
        setup.initial_admin_user_id = user.id
        setup.setup_started_at = datetime.now(timezone.utc)

        # 5. Audit log
        await self.repo.append_audit_log(
            event_code="setup.admin_registered",
            actor_user_id=user.id,
            target_type="user",
            target_id=user.id,
            source_ip=ip_address,
            user_agent=user_agent,
        )

        await self.session.commit()

        setup_token = encode_setup_token(user.id, self.settings)
        return SetupTokenResponse(
            setup_token=setup_token,
            expires_in=self.settings.setup_token_ttl_minutes * 60,
        )

    async def resume_setup(
        self,
        req: SetupResumeRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> SetupTokenResponse:
        """Allow the pending Administrator to re-authenticate and resume org setup."""
        setup = await self.repo.get_installation_setup()
        if setup is None or setup.state != "ADMIN_CREATED":
            raise SetupStateError("Installation setup is not in a resumable state.")

        _, normalized_email = EmailNormalizer.normalize(req.email)
        user = await self.repo.get_user_by_normalized_email(normalized_email)

        # Generic failure message prevents user enumeration
        if user is None or user.status != "SETUP_PENDING" or user.id != setup.initial_admin_user_id:
            await self.repo.append_audit_log(
                event_code="auth.setup_resume.failure",
                source_ip=ip_address,
                user_agent=user_agent,
                metadata={"email": normalized_email},
            )
            await self.session.commit()
            raise AuthenticationError("Invalid setup credentials.")

        auth_id = await self.repo.get_auth_identity(user.id, provider="LOCAL")
        if (
            auth_id is None
            or auth_id.password_hash is None
            or not verify_password(req.password, auth_id.password_hash)
        ):
            await self.repo.append_audit_log(
                event_code="auth.setup_resume.failure",
                actor_user_id=user.id,
                source_ip=ip_address,
                user_agent=user_agent,
            )
            await self.session.commit()
            raise AuthenticationError("Invalid setup credentials.")

        await self.repo.append_audit_log(
            event_code="auth.setup_resume.success",
            actor_user_id=user.id,
            source_ip=ip_address,
            user_agent=user_agent,
        )
        await self.session.commit()

        setup_token = encode_setup_token(user.id, self.settings)
        return SetupTokenResponse(
            setup_token=setup_token,
            expires_in=self.settings.setup_token_ttl_minutes * 60,
        )

    async def finalize_org_setup(
        self,
        req: OrgSetupRequest,
        initial_admin: User,
        setup: InstallationSetup,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[TokenResponse, str]:
        """Finalize organization setup atomically and transition state to COMPLETED.

        Returns (TokenResponse, refresh_token_opaque).
        """
        if setup.state != "ADMIN_CREATED":
            raise SetupStateError("Setup is not in the ADMIN_CREATED state.")

        website_str = str(req.website) if req.website is not None else None

        # 1. Create Organization
        org = await self.repo.create_organization(
            name=req.name,
            industry=req.industry,
            country_code=req.country_code,
            created_by_user_id=initial_admin.id,
            organization_type=req.organization_type,
            timezone_str=req.timezone,
            currency_code=req.currency_code,
            estimated_team_size_range=req.estimated_team_size_range,
            organization_age_years=req.organization_age_years,
            website=website_str,
            address=req.address,
        )

        # 2. Create OrganizationSettings
        await self.repo.create_organization_settings(
            organization_id=org.id,
            mandatory_site_for_assets=req.mandatory_site_for_assets,
            only_allow_leaf_locations=req.only_allow_leaf_locations,
            allow_unassigned_members_to_contribute_to_work_order=req.allow_unassigned_members_to_contribute_to_work_order,
            working_days=req.working_days,
            default_work_order_priority=req.default_work_order_priority,
            require_work_order_approval=req.require_work_order_approval,
        )

        # 2b. Provision default system asset categories
        from app.modules.assets.repositories.category_repository import CategoryRepository
        from app.modules.assets.services.category_service import CategoryService

        category_service = CategoryService(CategoryRepository(self.repo.session))
        await category_service.provision_system_categories(org.id)

        # 2c. Provision default activity-based PM checklists (9 checklists, 119 checkpoints)
        from app.modules.checklists.services.provisioning_service import (
            ChecklistProvisioningService,
        )

        checklist_provisioning = ChecklistProvisioningService(self.repo.session)
        await checklist_provisioning.provision_default_checklists(
            org.id,
            actor_user_id=initial_admin.id,
        )

        # 3. Associate and activate initial admin user
        initial_admin.organization_id = org.id
        initial_admin.status = "ACTIVE"
        initial_admin.activated_at = datetime.now(timezone.utc)

        # 4. Mark setup COMPLETED
        setup.organization_id = org.id
        setup.state = "COMPLETED"
        setup.completed_at = datetime.now(timezone.utc)

        # 5. Issue initial authenticated session
        access_token = encode_access_token(initial_admin.id, self.settings)
        refresh_token_opaque = generate_opaque_token()
        refresh_hash = hash_token(refresh_token_opaque)
        expires_at = datetime.now(timezone.utc) + timedelta(days=self.settings.jwt_refresh_ttl_days)

        await self.repo.create_session(
            user_id=initial_admin.id,
            refresh_token_hash=refresh_hash,
            expires_at=expires_at,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        await self.repo.append_audit_log(
            event_code="setup.organization_finalized",
            actor_user_id=initial_admin.id,
            target_type="organization",
            target_id=org.id,
            source_ip=ip_address,
            user_agent=user_agent,
        )

        # Stage transactional outbox event (organization.setup_completed.v2)
        org_envelope = EventEnvelope(
            event_type="organization.setup_completed.v2",
            event_version=2,
            aggregate_type="organization",
            aggregate_id=str(org.id),
            organization_id=org.id,
            payload=OrganizationSetupCompletedV2Payload(
                organization_id=org.id,
                organization_name=org.name,
                initial_admin_user_id=initial_admin.id,
                initial_admin_email=initial_admin.email,
                initial_admin_display_name=initial_admin.full_name,
                setup_completed_at=setup.completed_at or datetime.now(timezone.utc),
            ),
        )
        enqueue_outbox_event(self.session, org_envelope)

        # Stage transactional outbox event (user.welcome.v2) for first administrator activation
        welcome_envelope = EventEnvelope(
            event_type="user.welcome.v2",
            event_version=2,
            aggregate_type="user",
            aggregate_id=str(initial_admin.id),
            organization_id=org.id,
            payload=UserWelcomeV2Payload(
                user_id=initial_admin.id,
                organization_id=org.id,
                organization_name=org.name,
                recipient_email=initial_admin.email,
                display_name=initial_admin.full_name,
                activated_at=initial_admin.activated_at or datetime.now(timezone.utc),
            ),
        )
        enqueue_outbox_event(self.session, welcome_envelope)

        await self.session.commit()

        token_resp = TokenResponse(
            access_token=access_token,
            expires_in=self.settings.jwt_access_ttl_minutes * 60,
        )
        return token_resp, refresh_token_opaque

    # ── Auth ──────────────────────────────────────────────────────────────────

    async def login(
        self,
        req: LoginRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[TokenResponse, str]:
        """Authenticate user with email and password.

        Returns (TokenResponse, refresh_token_opaque).
        """
        _, normalized_email = EmailNormalizer.normalize(req.email)
        user = await self.repo.get_user_by_normalized_email(normalized_email)

        # Generic failure message to prevent email enumeration
        if user is None:
            raise AuthenticationError("Invalid email or password.")

        if user.status == "SETUP_PENDING":
            raise AuthenticationError("Account setup is pending completion. Please resume setup.")

        if user.status != "ACTIVE":
            raise AuthenticationError("Account is not active.")

        auth_id = await self.repo.get_auth_identity(user.id, provider="LOCAL")
        if (
            auth_id is None
            or auth_id.password_hash is None
            or not verify_password(req.password, auth_id.password_hash)
        ):
            await self.repo.append_audit_log(
                event_code="auth.login.failure",
                actor_user_id=user.id,
                source_ip=ip_address,
                user_agent=user_agent,
            )
            await self.session.commit()
            raise AuthenticationError("Invalid email or password.")

        await self.repo.update_user_last_login(user.id)

        access_token = encode_access_token(user.id, self.settings)
        refresh_token_opaque = generate_opaque_token()
        refresh_hash = hash_token(refresh_token_opaque)
        expires_at = datetime.now(timezone.utc) + timedelta(days=self.settings.jwt_refresh_ttl_days)

        await self.repo.create_session(
            user_id=user.id,
            refresh_token_hash=refresh_hash,
            expires_at=expires_at,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        await self.repo.append_audit_log(
            event_code="auth.login.success",
            actor_user_id=user.id,
            source_ip=ip_address,
            user_agent=user_agent,
        )
        await self.session.commit()

        token_resp = TokenResponse(
            access_token=access_token,
            expires_in=self.settings.jwt_access_ttl_minutes * 60,
        )
        return token_resp, refresh_token_opaque

    async def refresh_tokens(
        self,
        refresh_token_opaque: str | None,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[RefreshResponse, str]:
        """Rotate refresh token and issue new access token. Detects token reuse."""
        if not refresh_token_opaque:
            raise AuthenticationError("Refresh token cookie is required.")

        token_hash = hash_token(refresh_token_opaque)
        session_obj = await self.repo.get_session_by_token_hash(token_hash)

        if session_obj is None:
            raise AuthenticationError("Invalid refresh token session.")

        # Token reuse detection
        if session_obj.revoked_at is not None:
            # Immediate defense: revoke all sessions for this compromised user
            await self.repo.revoke_all_user_sessions(session_obj.user_id)
            await self.repo.append_audit_log(
                event_code="auth.token_reuse_detected",
                actor_user_id=session_obj.user_id,
                source_ip=ip_address,
                user_agent=user_agent,
            )
            await self.session.commit()
            raise AuthenticationError("Refresh token has already been used. All sessions revoked.")

        now = datetime.now(timezone.utc)
        if session_obj.expires_at < now:
            await self.repo.revoke_session(session_obj.id)
            await self.session.commit()
            raise AuthenticationError("Refresh token has expired. Please log in again.")

        user = await self.repo.get_user_by_id(session_obj.user_id)
        if user is None or user.status != "ACTIVE":
            await self.repo.revoke_session(session_obj.id)
            await self.session.commit()
            raise AuthenticationError("User is no longer active.")

        # Rotate: revoke old session, create new session
        await self.repo.revoke_session(session_obj.id)
        new_opaque = generate_opaque_token()
        new_hash = hash_token(new_opaque)
        new_exp = now + timedelta(days=self.settings.jwt_refresh_ttl_days)

        await self.repo.create_session(
            user_id=user.id,
            refresh_token_hash=new_hash,
            expires_at=new_exp,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        access_token = encode_access_token(user.id, self.settings)
        await self.session.commit()

        return (
            RefreshResponse(
                access_token=access_token,
                expires_in=self.settings.jwt_access_ttl_minutes * 60,
            ),
            new_opaque,
        )

    async def logout(
        self,
        current_user: User,
        refresh_token_opaque: str | None = None,
    ) -> None:
        """Revoke current session on logout."""
        if refresh_token_opaque:
            token_hash = hash_token(refresh_token_opaque)
            session_obj = await self.repo.get_session_by_token_hash(token_hash)
            if session_obj and session_obj.user_id == current_user.id:
                await self.repo.revoke_session(session_obj.id)

        await self.repo.append_audit_log(
            event_code="auth.logout",
            actor_user_id=current_user.id,
        )
        await self.session.commit()

    async def get_me(self, current_user: User) -> MeResponse:
        """Return profile, roles, and effective permissions for current user."""
        roles = await self.access_repo.get_user_roles(current_user.id)
        perms = await self.access_repo.get_effective_permissions(current_user.id)
        return MeResponse(
            user=UserOut.model_validate(current_user),
            roles=[RoleOut.model_validate(r) for r in roles],
            effective_permissions=sorted(perms),
        )

    async def change_password(
        self,
        current_user: User,
        req: ChangePasswordRequest,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> None:
        """Change user password and revoke all existing sessions."""
        auth_id = await self.repo.get_auth_identity(current_user.id, provider="LOCAL")
        if (
            auth_id is None
            or auth_id.password_hash is None
            or not verify_password(req.current_password, auth_id.password_hash)
        ):
            raise ValidationError("Current password does not match.")

        new_hash = hash_password(req.new_password)
        await self.repo.update_auth_identity_password(current_user.id, new_hash, provider="LOCAL")

        # Revoke all active sessions on password change
        await self.repo.revoke_all_user_sessions(current_user.id)

        await self.repo.append_audit_log(
            event_code="auth.password_changed",
            actor_user_id=current_user.id,
            source_ip=ip_address,
            user_agent=user_agent,
        )
        await self.session.commit()

    # ── Organization profile & settings ───────────────────────────────────────

    async def get_organization(self, org_id: UUID) -> OrganizationOut:
        """Fetch organization profile."""
        org = await self.repo.get_organization(org_id)
        if org is None:
            raise NotFoundError("Organization not found.")
        return OrganizationOut.model_validate(org)

    async def update_organization(
        self,
        org_id: UUID,
        req: OrgUpdateRequest,
        actor: User,
    ) -> OrganizationOut:
        """Update allow-listed fields of organization."""
        org = await self.repo.get_organization(org_id)
        if org is None:
            raise NotFoundError("Organization not found.")

        for field, value in req.model_dump(exclude_unset=True).items():
            if field == "website" and value is not None:
                setattr(org, field, str(value))
            else:
                setattr(org, field, value)

        await self.repo.append_audit_log(
            event_code="organization.profile_updated",
            actor_user_id=actor.id,
            target_type="organization",
            target_id=org.id,
        )
        await self.session.commit()
        return OrganizationOut.model_validate(org)

    async def get_organization_settings(self, org_id: UUID) -> OrgSettingsOut:
        """Fetch organization operational settings."""
        settings_obj = await self.repo.get_organization_settings(org_id)
        if settings_obj is None:
            raise NotFoundError("Organization settings not found.")
        return OrgSettingsOut.model_validate(settings_obj)

    async def update_organization_settings(
        self,
        org_id: UUID,
        req: OrgSettingsUpdateRequest,
        actor: User,
    ) -> OrgSettingsOut:
        """Update allow-listed fields of organization settings."""
        settings_obj = await self.repo.get_organization_settings(org_id)
        if settings_obj is None:
            raise NotFoundError("Organization settings not found.")

        if req.settings_json is not None:
            if "location.multi_site_enabled" in req.settings_json:
                val = req.settings_json["location.multi_site_enabled"]
                if not isinstance(val, bool):
                    raise ValidationError(
                        "Setting 'location.multi_site_enabled' must be a boolean."
                    )
                from app.modules.locations.services.configuration import (
                    acquire_hierarchy_exclusive_lock,
                    validate_multi_site_transition,
                )

                await acquire_hierarchy_exclusive_lock(self.session)
                curr_json = settings_obj.settings_json or {}
                current_enabled = curr_json.get("location.multi_site_enabled") is True
                if val != current_enabled:
                    await validate_multi_site_transition(self.session, val)

        for field, value in req.model_dump(exclude_unset=True).items():
            setattr(settings_obj, field, value)

        await self.repo.append_audit_log(
            event_code="organization.settings_updated",
            actor_user_id=actor.id,
            target_type="organization_settings",
            target_id=settings_obj.id,
        )
        await self.session.commit()
        return OrgSettingsOut.model_validate(settings_obj)
