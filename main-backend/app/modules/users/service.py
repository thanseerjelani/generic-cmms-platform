"""Business service for User Management, Invitations, and Role Assignments."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from app.core.config import get_settings
from app.core.crypto import encrypt_invitation_token, parse_encryption_key
from app.core.exceptions import (
    AdminSelfProtectionError,
    AuthorizationError,
    ConflictError,
    LastAdminProtectionError,
    NotFoundError,
    ValidationError,
)
from app.core.security import generate_opaque_token, hash_password, hash_token
from app.core.validators import EmailNormalizer
from app.events.outbox import enqueue_outbox_event
from app.events.schemas import EventEnvelope, UserInvitedV2Payload, UserWelcomeV2Payload
from app.modules.access_control.policy_engine import check_role_assignability
from app.modules.access_control.repository import AccessControlRepository
from app.modules.access_control.service import AccessControlService
from app.modules.identity.models import Organization
from app.modules.users.repository import UserRepository
from app.modules.users.schemas import (
    EmailChangeInitiateRequest,
    EmailChangeVerificationOut,
    EmailChangeVerifyRequest,
    InvitationAcceptRequest,
    InvitationOut,
    MyDepartmentOut,
    MyOrganizationOut,
    MyProfileOut,
    MyProfileUpdateRequest,
    MyTeamMembershipOut,
    UserDetailOut,
    UserInviteRequest,
    UserListItem,
    UserListResponse,
    UserStatusUpdateRequest,
    UserUpdateRequest,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from app.modules.identity.models import User
    from app.modules.users.schemas import UserEffectivePermissionsOut


class UserService:
    """Service orchestrating user provisioning, invitations, and lifecycle events."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.user_repo = UserRepository(session)
        self.ac_repo = AccessControlRepository(session)
        self.ac_service = AccessControlService(session)
        self.settings = get_settings()

    async def invite_user(self, actor: User, req: UserInviteRequest) -> InvitationOut:
        """Invite a new user with specified role(s) to the organization."""
        if actor.organization_id is None:
            raise ValidationError(
                "Administrator must be linked to an organization to invite users."
            )

        org_id = actor.organization_id

        # 1. Enforce role assignability for each requested role
        actor_roles = await self.ac_repo.get_user_roles(actor.id)
        actor_role_codes = {r.code for r in actor_roles}
        actor_perms = await self.ac_repo.get_effective_permissions(actor.id)

        roles_to_assign = []
        for role_code in req.role_codes:
            role = await self.ac_repo.get_role_by_code(role_code, organization_id=org_id)
            if role is None or not role.is_active:
                raise NotFoundError(f"Role '{role_code}' does not exist or is inactive.")
            check_role_assignability(
                actor_role_codes,
                role.code,
                actor_perms,
                target_is_custom=(not role.is_system),
            )
            roles_to_assign.append(role)

        # 2. Check email uniqueness
        display_email, normalized_email = EmailNormalizer.normalize(req.email)
        existing_user = await self.user_repo.get_user_by_normalized_email(normalized_email)
        if existing_user is not None:
            raise ConflictError(f"User with email '{display_email}' already exists.")

        # 3. Validate department if provided
        if req.department_id is not None:
            dept = await self.user_repo.get_department(req.department_id, org_id)
            if dept is None:
                raise NotFoundError("Department not found in this organization.")

        # 4. Create user in INVITED status
        new_user = await self.user_repo.create_invited_user(
            organization_id=org_id,
            full_name=req.full_name,
            email=display_email,
            normalized_email=normalized_email,
            department_id=req.department_id,
            mobile_number=req.mobile_number,
            employee_id=req.employee_id,
        )

        # 5. Assign roles
        for role in roles_to_assign:
            await self.ac_repo.assign_role(
                user_id=new_user.id,
                role_id=role.id,
                assigned_by_user_id=actor.id,
            )

        # 6. Generate cryptographically secure token & hash
        raw_token = generate_opaque_token()
        token_hash = hash_token(raw_token)
        ttl_days = getattr(self.settings, "invitation_token_ttl_days", 7)
        expires_at = datetime.now(timezone.utc) + timedelta(days=ttl_days)

        invitation = await self.user_repo.create_invitation(
            organization_id=org_id,
            user_id=new_user.id,
            invited_by_user_id=actor.id,
            token_hash=token_hash,
            expires_at=expires_at,
        )

        # 7. Record audit log (never include raw token)
        await self.user_repo.record_audit_log(
            event_code="USER_INVITED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=new_user.id,
            metadata={
                "email": display_email,
                "roles": req.role_codes,
                "invitation_id": str(invitation.id),
            },
        )

        # 8. Stage transactional outbox event (user.invited.v2)
        if not self.settings.invitation_handoff_key:
            raise ValidationError(
                "invitation_handoff_key must be configured to generate invitation events."
            )
        key_bytes = parse_encryption_key(self.settings.invitation_handoff_key)

        org = await self.session.get(Organization, org_id)
        org_name = org.name if org else "Generic CMMS Organization"
        role_names = [role.name for role in roles_to_assign]
        inviter_display_name = actor.full_name or actor.email

        event_id = uuid4()
        encrypted_token = encrypt_invitation_token(
            token=raw_token,
            key_bytes=key_bytes,
            kid=self.settings.invitation_handoff_key_id,
            invitation_id=invitation.id,
            event_id=event_id,
        )

        envelope = EventEnvelope(
            event_id=event_id,
            event_type="user.invited.v2",
            event_version=2,
            aggregate_type="user_invitation",
            aggregate_id=str(invitation.id),
            organization_id=org_id,
            payload=UserInvitedV2Payload(
                invitation_id=invitation.id,
                invited_user_id=new_user.id,
                recipient_email=display_email,
                invited_by_user_id=actor.id,
                inviter_display_name=inviter_display_name,
                organization_id=org_id,
                organization_name=org_name,
                roles=role_names,
                expires_at=invitation.expires_at,
                encrypted_token=encrypted_token,
            ),
        )
        enqueue_outbox_event(self.session, envelope)

        # 9. Check if dev raw token retrieval is permitted
        dev_token = None
        if self.settings.expose_invitation_tokens_in_dev and self.settings.app_env in {
            "local",
            "test",
        }:
            dev_token = raw_token

        return InvitationOut(
            id=invitation.id,
            organization_id=invitation.organization_id,
            user_id=invitation.user_id,
            invited_by_user_id=invitation.invited_by_user_id,
            email=new_user.email,
            full_name=new_user.full_name,
            status=invitation.status,
            expires_at=invitation.expires_at,
            created_at=invitation.created_at,
            dev_raw_token=dev_token,
        )

    async def accept_invitation(self, req: InvitationAcceptRequest) -> dict[str, str]:
        """Accept an invitation using a raw token and activate the user account."""
        token_hash = hash_token(req.token)
        invitation = await self.user_repo.get_invitation_by_token_hash(token_hash)
        if invitation is None:
            raise ValidationError("Invalid invitation token.")

        if invitation.status == "REVOKED":
            raise ValidationError("Invitation has been revoked.")
        if invitation.status == "ACCEPTED":
            raise ValidationError("Invitation has already been accepted.")

        now = datetime.now(timezone.utc)
        if invitation.status == "EXPIRED" or invitation.expires_at < now:
            if invitation.status != "EXPIRED":
                await self.user_repo.update_invitation(invitation, status="EXPIRED")
            raise ValidationError("Invitation has expired.")

        user = await self.user_repo.get_user_by_id(invitation.user_id)
        if user is None:
            raise NotFoundError("User account associated with invitation does not exist.")

        # Hash password and create auth identity
        pw_hash = hash_password(req.password)
        from app.modules.identity.models import AuthIdentity

        auth_id = AuthIdentity(
            user_id=user.id,
            provider="LOCAL",
            password_hash=pw_hash,
        )
        self.session.add(auth_id)

        # Update user status to ACTIVE
        await self.user_repo.update_user(
            user,
            status="ACTIVE",
            activated_at=now,
            email_verified_at=now,
        )

        # Update invitation to ACCEPTED
        await self.user_repo.update_invitation(
            invitation,
            status="ACCEPTED",
            accepted_at=now,
        )

        # Enqueue user.welcome.v2 outbox event
        org = await self.session.get(Organization, invitation.organization_id)
        org_name = org.name if org else "Generic CMMS Organization"
        welcome_event_id = uuid4()
        display_name = user.full_name or user.email
        welcome_envelope = EventEnvelope(
            event_id=welcome_event_id,
            event_type="user.welcome.v2",
            event_version=2,
            aggregate_type="user",
            aggregate_id=str(user.id),
            organization_id=invitation.organization_id,
            payload=UserWelcomeV2Payload(
                user_id=user.id,
                organization_id=invitation.organization_id,
                organization_name=org_name,
                recipient_email=user.email,
                display_name=display_name,
                activated_at=now,
            ),
        )
        enqueue_outbox_event(self.session, welcome_envelope)

        # Record audit log
        await self.user_repo.record_audit_log(
            event_code="USER_ACTIVATED",
            actor_user_id=user.id,
            target_type="user",
            target_id=user.id,
            metadata={"email": user.email, "invitation_id": str(invitation.id)},
        )

        return {
            "status": "accepted",
            "message": "Account activated successfully. You may now log in.",
        }

    async def resend_invitation(self, actor: User, invitation_id: UUID) -> InvitationOut:
        """Revoke the current invitation token and issue a fresh one."""
        invitation = await self.user_repo.get_invitation_by_id(
            invitation_id, organization_id=actor.organization_id
        )
        if invitation is None:
            raise NotFoundError("Invitation not found.")

        if invitation.status == "ACCEPTED":
            raise ValidationError("Cannot resend an already accepted invitation.")

        user = await self.user_repo.get_user_by_id(invitation.user_id)
        if user is None:
            raise NotFoundError("User not found.")

        # Revoke existing invitation
        now = datetime.now(timezone.utc)
        await self.user_repo.update_invitation(invitation, status="REVOKED", revoked_at=now)

        # Create new invitation
        raw_token = generate_opaque_token()
        token_hash = hash_token(raw_token)
        ttl_days = getattr(self.settings, "invitation_token_ttl_days", 7)
        expires_at = now + timedelta(days=ttl_days)

        new_invitation = await self.user_repo.create_invitation(
            organization_id=invitation.organization_id,
            user_id=user.id,
            invited_by_user_id=actor.id,
            token_hash=token_hash,
            expires_at=expires_at,
        )

        # Encrypt token and enqueue user.invited.v2 outbox event
        if not self.settings.invitation_handoff_key:
            raise ValidationError(
                "invitation_handoff_key must be configured to generate invitation events."
            )
        key_bytes = parse_encryption_key(self.settings.invitation_handoff_key)

        org = await self.session.get(Organization, invitation.organization_id)
        org_name = org.name if org else "Generic CMMS Organization"
        role_names = await self.user_repo.get_user_role_names(user.id)
        inviter_display_name = actor.full_name or actor.email

        event_id = uuid4()
        encrypted_token = encrypt_invitation_token(
            token=raw_token,
            key_bytes=key_bytes,
            kid=self.settings.invitation_handoff_key_id,
            invitation_id=new_invitation.id,
            event_id=event_id,
        )

        envelope = EventEnvelope(
            event_id=event_id,
            event_type="user.invited.v2",
            event_version=2,
            aggregate_type="user_invitation",
            aggregate_id=str(new_invitation.id),
            organization_id=new_invitation.organization_id,
            payload=UserInvitedV2Payload(
                invitation_id=new_invitation.id,
                invited_user_id=user.id,
                recipient_email=user.email,
                invited_by_user_id=actor.id,
                inviter_display_name=inviter_display_name,
                organization_id=new_invitation.organization_id,
                organization_name=org_name,
                roles=role_names,
                expires_at=new_invitation.expires_at,
                encrypted_token=encrypted_token,
            ),
        )
        enqueue_outbox_event(self.session, envelope)

        await self.user_repo.record_audit_log(
            event_code="INVITATION_RESENT",
            actor_user_id=actor.id,
            target_type="invitation",
            target_id=new_invitation.id,
            metadata={"user_id": str(user.id), "previous_invitation_id": str(invitation.id)},
        )

        dev_token = None
        if self.settings.expose_invitation_tokens_in_dev and self.settings.app_env in {
            "local",
            "test",
        }:
            dev_token = raw_token

        return InvitationOut(
            id=new_invitation.id,
            organization_id=new_invitation.organization_id,
            user_id=new_invitation.user_id,
            invited_by_user_id=new_invitation.invited_by_user_id,
            email=user.email,
            full_name=user.full_name,
            status=new_invitation.status,
            expires_at=new_invitation.expires_at,
            created_at=new_invitation.created_at,
            dev_raw_token=dev_token,
        )

    async def revoke_invitation(self, actor: User, invitation_id: UUID) -> dict[str, str]:
        """Revoke a pending invitation."""
        invitation = await self.user_repo.get_invitation_by_id(
            invitation_id, organization_id=actor.organization_id
        )
        if invitation is None:
            raise NotFoundError("Invitation not found.")

        if invitation.status != "PENDING":
            raise ValidationError(f"Cannot revoke an invitation in '{invitation.status}' status.")

        now = datetime.now(timezone.utc)
        await self.user_repo.update_invitation(invitation, status="REVOKED", revoked_at=now)

        await self.user_repo.record_audit_log(
            event_code="INVITATION_REVOKED",
            actor_user_id=actor.id,
            target_type="invitation",
            target_id=invitation.id,
        )

        return {"status": "revoked"}

    async def list_invitations(self, actor: User, status: str | None = None) -> list[InvitationOut]:
        """List invitations within the actor's organization."""
        invs = await self.user_repo.list_invitations(actor.organization_id, status=status)
        results = []
        for inv in invs:
            user = await self.user_repo.get_user_by_id(inv.user_id)
            results.append(
                InvitationOut(
                    id=inv.id,
                    organization_id=inv.organization_id,
                    user_id=inv.user_id,
                    invited_by_user_id=inv.invited_by_user_id,
                    email=user.email if user else "",
                    full_name=user.full_name if user else "",
                    status=inv.status,
                    expires_at=inv.expires_at,
                    accepted_at=inv.accepted_at,
                    revoked_at=inv.revoked_at,
                    created_at=inv.created_at,
                    dev_raw_token=None,  # Never expose raw tokens in listings
                )
            )
        return results

    # ── User Profile & Lifecycle Operations ──────────────────────────────────

    async def _resolve_user(self, actor: User, user_identifier: str | UUID) -> User:
        """Resolve a user by UUID or user_code within the actor's organization."""
        if isinstance(user_identifier, UUID):
            user = await self.user_repo.get_user_by_id(
                user_identifier, organization_id=actor.organization_id
            )
        else:
            user = await self.user_repo.get_user_by_identifier(
                str(user_identifier), organization_id=actor.organization_id
            )
        if user is None:
            raise NotFoundError("User not found in this organization.")
        return user

    async def list_users(
        self,
        actor: User,
        department_id: UUID | None = None,
        status: str | None = None,
        role_code: str | None = None,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> UserListResponse:
        """List users for the actor's organization with filters."""
        if actor.organization_id is None:
            return UserListResponse(items=[], total=0, limit=limit, offset=offset)

        user_tuples, total = await self.user_repo.list_users(
            organization_id=actor.organization_id,
            department_id=department_id,
            status=status,
            role_code=role_code,
            search=search,
            limit=limit,
            offset=offset,
        )

        items = [
            UserListItem(
                id=u.id,
                user_code=u.user_code,
                organization_id=u.organization_id,
                full_name=u.full_name,
                preferred_display_name=u.preferred_display_name,
                email=u.email,
                mobile_number=u.mobile_number,
                employee_id=u.employee_id,
                department_id=u.department_id,
                status=u.status,
                roles=roles,
                created_at=u.created_at,
                last_login_at=u.last_login_at,
            )
            for u, roles in user_tuples
        ]

        return UserListResponse(items=items, total=total, limit=limit, offset=offset)

    async def _resolve_user_shift(self, user: User):
        """Resolve the operational shift assigned to the user or inherited from their department."""
        from sqlalchemy import select

        from app.modules.identity.models import Shift
        from app.modules.users.schemas import UserShiftDetailOut

        if not user.organization_id:
            return None, "NO_SHIFT"

        # 1. Department-level resolution
        if user.department_id is not None:
            stmt = select(Shift).where(
                Shift.organization_id == user.organization_id,
                Shift.department_id == user.department_id,
                Shift.status == "ACTIVE",
            )
            res = await self.session.execute(stmt)
            dept_shifts = list(res.scalars().all())

            if len(dept_shifts) == 1:
                shift = dept_shifts[0]
                return (
                    UserShiftDetailOut(
                        id=shift.id,
                        shift_code=shift.shift_code,
                        name=shift.name,
                        start_time=shift.start_time,
                        end_time=shift.end_time,
                        crosses_midnight=shift.crosses_midnight,
                        working_days=shift.working_days or [],
                    ),
                    "DEPARTMENT_SHIFT",
                )
            elif len(dept_shifts) > 1:
                # Ambiguous department shifts: do NOT fall back to organization default
                return None, "AMBIGUOUS_DEPARTMENT"

        # 2. Organization-level fallback (when user has no department,
        # or department has zero active shifts)
        stmt = select(Shift).where(
            Shift.organization_id == user.organization_id,
            Shift.department_id.is_(None),
            Shift.status == "ACTIVE",
        )
        res = await self.session.execute(stmt)
        org_shifts = list(res.scalars().all())

        if len(org_shifts) == 1:
            shift = org_shifts[0]
            return (
                UserShiftDetailOut(
                    id=shift.id,
                    shift_code=shift.shift_code,
                    name=shift.name,
                    start_time=shift.start_time,
                    end_time=shift.end_time,
                    crosses_midnight=shift.crosses_midnight,
                    working_days=shift.working_days or [],
                ),
                "ORGANIZATION_DEFAULT",
            )
        elif len(org_shifts) > 1:
            return None, "AMBIGUOUS_ORGANIZATION_DEFAULT"

        return None, "NO_SHIFT"

    async def get_user_detail(self, actor: User, user_identifier: str | UUID) -> UserDetailOut:
        """Fetch detailed profile of a user in the caller's organization."""
        user = await self._resolve_user(actor, user_identifier)

        roles = await self.ac_repo.get_user_roles(user.id)
        from app.modules.access_control.schemas import RoleOut

        role_outs = [
            RoleOut(
                id=r.id,
                code=r.code,
                name=r.name,
                description=r.description,
                is_system=r.is_system,
                is_active=r.is_active,
                organization_id=r.organization_id,
            )
            for r in roles
        ]

        shift_out, shift_status = await self._resolve_user_shift(user)

        return UserDetailOut(
            id=user.id,
            user_code=user.user_code,
            organization_id=user.organization_id,
            full_name=user.full_name,
            preferred_display_name=user.preferred_display_name,
            email=user.email,
            mobile_number=user.mobile_number,
            employee_id=user.employee_id,
            department_id=user.department_id,
            status=user.status,
            force_password_change=user.force_password_change,
            email_verified_at=user.email_verified_at,
            activated_at=user.activated_at,
            last_login_at=user.last_login_at,
            created_at=user.created_at,
            updated_at=user.updated_at,
            roles=role_outs,
            shift=shift_out,
            shift_resolution_status=shift_status,
        )

    async def get_user_effective_permissions_with_provenance(
        self, actor: User, user_identifier: str | UUID
    ) -> UserEffectivePermissionsOut:
        """Calculate authoritative effective permissions with granting role provenance.

        - Discovers all active assigned roles for the user.
        - Fetches granted permissions for each active role.
        - Aggregates permissions into a unique set, linking each permission to its granting roles.
        - Inactive roles contribute no permissions.
        """
        user = await self._resolve_user(actor, user_identifier)
        active_roles = await self.ac_repo.get_user_roles(user.id)

        from app.modules.users.schemas import (
            PermissionWithProvenanceOut,
            RoleSummaryOut,
            UserEffectivePermissionsOut,
        )

        role_summaries: list[RoleSummaryOut] = [
            RoleSummaryOut(
                id=r.id,
                code=r.code,
                name=r.name,
                description=r.description,
                is_system=r.is_system,
                is_active=r.is_active,
                organization_id=r.organization_id,
            )
            for r in active_roles
        ]

        role_map = {r.id: r for r in role_summaries}
        perm_map: dict[str, tuple[Any, list[RoleSummaryOut]]] = {}

        for role in active_roles:
            role_perms = await self.ac_repo.get_role_permissions(role.id)
            r_summary = role_map[role.id]
            for p in role_perms:
                if p.code not in perm_map:
                    perm_map[p.code] = (p, [r_summary])
                else:
                    existing_roles = perm_map[p.code][1]
                    if r_summary not in existing_roles:
                        existing_roles.append(r_summary)

        sorted_perms = sorted(
            perm_map.values(), key=lambda item: (item[0].module_code, item[0].code)
        )

        perm_outs: list[PermissionWithProvenanceOut] = [
            PermissionWithProvenanceOut(
                id=p.id,
                code=p.code,
                name=p.description or p.code,
                description=p.description,
                module_code=p.module_code,
                resource_code=p.resource_code,
                action_code=p.action_code,
                assignable_to_custom_roles=p.assignable_to_custom_roles,
                granted_by_roles=granting_roles,
            )
            for p, granting_roles in sorted_perms
        ]

        modules = sorted({p.module_code for p, _ in sorted_perms})

        return UserEffectivePermissionsOut(
            user_id=user.id,
            user_code=user.user_code,
            roles=role_summaries,
            permissions=perm_outs,
            total_permissions=len(perm_outs),
            modules=modules,
        )

    async def update_user(
        self, actor: User, user_identifier: str | UUID, req: UserUpdateRequest
    ) -> UserDetailOut:
        """Update mutable fields of a user record by an authorized administrator."""
        user = await self._resolve_user(actor, user_identifier)

        if actor.organization_id is not None and user.organization_id != actor.organization_id:
            raise NotFoundError("User not found.")

        if req.department_id is not None:
            dept = await self.user_repo.get_department(req.department_id, actor.organization_id)
            if dept is None:
                raise NotFoundError("Department not found in this organization.")

        if req.employee_id is not None and actor.organization_id is not None:
            existing_emp = await self.user_repo.get_user_by_employee_id(
                actor.organization_id, req.employee_id, exclude_user_id=user.id
            )
            if existing_emp is not None:
                raise ConflictError(
                    f"Employee ID '{req.employee_id}' is already assigned "
                    "to another user in this organization."
                )

        before_state = {
            "full_name": user.full_name,
            "preferred_display_name": user.preferred_display_name,
            "mobile_number": user.mobile_number,
            "employee_id": user.employee_id,
            "department_id": str(user.department_id) if user.department_id else None,
        }

        updates = req.model_dump(exclude_unset=True)
        if updates:
            await self.user_repo.update_user(user, **updates)
            await self.user_repo.record_audit_log(
                event_code="USER_UPDATED",
                actor_user_id=actor.id,
                target_type="user",
                target_id=user.id,
                metadata={
                    "organization_id": str(actor.organization_id)
                    if actor.organization_id
                    else None,
                    "before": before_state,
                    "after": {
                        k: (str(v) if isinstance(v, UUID) else v) for k, v in updates.items()
                    },
                },
            )

        return await self.get_user_detail(actor, user.id)

    async def update_my_profile(self, actor: User, req: MyProfileUpdateRequest) -> MyProfileOut:
        """Self-service profile update allowing user to update their preferred display name."""
        db_user = await self.user_repo.get_user_by_id(actor.id)
        if db_user is None:
            raise NotFoundError("User account not found.")

        old_preferred = db_user.preferred_display_name
        updates = req.model_dump(exclude_unset=True)
        if updates:
            await self.user_repo.update_user(db_user, **updates)
            await self.user_repo.record_audit_log(
                event_code="USER_PROFILE_UPDATED",
                actor_user_id=actor.id,
                target_type="user",
                target_id=actor.id,
                metadata={
                    "organization_id": str(actor.organization_id)
                    if actor.organization_id
                    else None,
                    "action": "UPDATE_PREFERRED_NAME",
                    "before": {"preferred_display_name": old_preferred},
                    "after": {"preferred_display_name": db_user.preferred_display_name},
                },
            )

        return await self.get_my_profile(db_user)

    async def initiate_email_change(
        self, actor: User, user_identifier: str | UUID, req: EmailChangeInitiateRequest
    ) -> EmailChangeVerificationOut:
        """Initiate a verified email change process for an account within the organization."""
        user = await self._resolve_user(actor, user_identifier)

        if actor.organization_id is not None and user.organization_id != actor.organization_id:
            raise NotFoundError("User not found.")

        display_email, normalized_email = EmailNormalizer.normalize(req.new_email)
        if normalized_email == user.normalized_email:
            raise ValidationError(
                "New email address must be different from the current email address."
            )

        existing_user = await self.user_repo.get_user_by_normalized_email(normalized_email)
        if existing_user is not None and existing_user.id != user.id:
            raise ConflictError(f"Email '{display_email}' is already in use by another user.")

        is_pending = await self.user_repo.is_normalized_email_pending_for_another_user(
            normalized_email, exclude_user_id=user.id
        )
        if is_pending:
            raise ConflictError(
                f"Email '{display_email}' has a pending change request for another account."
            )

        # Supersede any previous pending email change tokens for this user
        await self.user_repo.supersede_pending_email_changes(user.id)

        raw_token = generate_opaque_token()
        token_hash = hash_token(raw_token)
        expires_at = datetime.now(timezone.utc) + timedelta(hours=24)

        verification = await self.user_repo.create_email_change_verification(
            user_id=user.id,
            new_email=display_email,
            new_normalized_email=normalized_email,
            token_hash=token_hash,
            expires_at=expires_at,
        )

        await self.user_repo.record_audit_log(
            event_code="EMAIL_CHANGE_INITIATED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=user.id,
            metadata={
                "organization_id": str(actor.organization_id) if actor.organization_id else None,
                "old_email": user.email,
                "new_email": display_email,
                "verification_id": str(verification.id),
            },
        )

        dev_token = None
        if getattr(self.settings, "expose_invitation_tokens_in_dev", False) and getattr(
            self.settings, "app_env", ""
        ) in {"local", "test"}:
            dev_token = raw_token

        return EmailChangeVerificationOut(
            id=verification.id,
            user_id=verification.user_id,
            new_email=verification.new_email,
            status=verification.status,
            expires_at=verification.expires_at,
            created_at=verification.created_at,
            dev_raw_token=dev_token,
        )

    async def get_pending_email_change(
        self, actor: User, user_identifier: str | UUID
    ) -> EmailChangeVerificationOut | None:
        """Retrieve active pending email change for user."""
        user = await self._resolve_user(actor, user_identifier)

        if actor.organization_id is not None and user.organization_id != actor.organization_id:
            raise NotFoundError("User not found.")

        verification = await self.user_repo.get_pending_email_change_by_user(user.id)
        if verification is None:
            return None

        if verification.expires_at < datetime.now(timezone.utc):
            verification.status = "EXPIRED"
            await self.session.flush()
            return None

        return EmailChangeVerificationOut(
            id=verification.id,
            user_id=verification.user_id,
            new_email=verification.new_email,
            status=verification.status,
            expires_at=verification.expires_at,
            created_at=verification.created_at,
            dev_raw_token=None,
        )

    async def resend_email_change(
        self, actor: User, user_identifier: str | UUID
    ) -> EmailChangeVerificationOut:
        """Resend email verification link by invalidating previous token."""
        user = await self._resolve_user(actor, user_identifier)

        if actor.organization_id is not None and user.organization_id != actor.organization_id:
            raise NotFoundError("User not found.")

        pending = await self.user_repo.get_pending_email_change_by_user(user.id)
        if pending is None:
            raise NotFoundError("No pending email change found for this user.")

        new_email = pending.new_email
        new_normalized = pending.new_normalized_email

        await self.user_repo.supersede_pending_email_changes(user.id)

        raw_token = generate_opaque_token()
        token_hash = hash_token(raw_token)
        expires_at = datetime.now(timezone.utc) + timedelta(hours=24)

        new_ver = await self.user_repo.create_email_change_verification(
            user_id=user.id,
            new_email=new_email,
            new_normalized_email=new_normalized,
            token_hash=token_hash,
            expires_at=expires_at,
        )

        await self.user_repo.record_audit_log(
            event_code="EMAIL_CHANGE_RESENT",
            actor_user_id=actor.id,
            target_type="user",
            target_id=user.id,
            metadata={
                "organization_id": str(actor.organization_id) if actor.organization_id else None,
                "new_email": new_email,
                "verification_id": str(new_ver.id),
            },
        )

        dev_token = None
        if getattr(self.settings, "expose_invitation_tokens_in_dev", False) and getattr(
            self.settings, "app_env", ""
        ) in {"local", "test"}:
            dev_token = raw_token

        return EmailChangeVerificationOut(
            id=new_ver.id,
            user_id=new_ver.user_id,
            new_email=new_ver.new_email,
            status=new_ver.status,
            expires_at=new_ver.expires_at,
            created_at=new_ver.created_at,
            dev_raw_token=dev_token,
        )

    async def cancel_email_change(self, actor: User, user_identifier: str | UUID) -> dict[str, str]:
        """Cancel a pending email change."""
        user = await self._resolve_user(actor, user_identifier)

        if actor.organization_id is not None and user.organization_id != actor.organization_id:
            raise NotFoundError("User not found.")

        pending = await self.user_repo.get_pending_email_change_by_user(user.id)
        if pending is None:
            raise NotFoundError("No pending email change found for this user.")

        await self.user_repo.supersede_pending_email_changes(user.id)

        await self.user_repo.record_audit_log(
            event_code="EMAIL_CHANGE_CANCELLED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=user.id,
            metadata={
                "organization_id": str(actor.organization_id) if actor.organization_id else None,
                "cancelled_email": pending.new_email,
            },
        )

        return {"message": "Pending email change cancelled successfully."}

    async def verify_email_change(self, req: EmailChangeVerifyRequest) -> dict[str, str]:
        """Verify email change token and activate new email address."""
        token_hash = hash_token(req.token.strip())
        verification = await self.user_repo.get_email_change_by_token_hash(token_hash)
        if verification is None or verification.status != "PENDING":
            raise ValidationError("Invalid or expired email verification token.")

        if verification.expires_at < datetime.now(timezone.utc):
            verification.status = "EXPIRED"
            await self.session.flush()
            raise ValidationError("Email verification token has expired.")

        user = await self.user_repo.get_user_by_id(verification.user_id)
        if user is None:
            raise NotFoundError("User account not found.")

        existing = await self.user_repo.get_user_by_normalized_email(
            verification.new_normalized_email
        )
        if existing is not None and existing.id != user.id:
            raise ConflictError(
                f"Email '{verification.new_email}' has already been claimed by another user."
            )

        old_email = user.email
        user.email = verification.new_email
        user.normalized_email = verification.new_normalized_email
        user.email_verified_at = datetime.now(timezone.utc)
        user.updated_at = datetime.now(timezone.utc)

        verification.status = "VERIFIED"
        verification.verified_at = datetime.now(timezone.utc)
        await self.session.flush()

        await self.user_repo.record_audit_log(
            event_code="EMAIL_CHANGE_VERIFIED",
            actor_user_id=user.id,
            target_type="user",
            target_id=user.id,
            metadata={
                "organization_id": str(user.organization_id) if user.organization_id else None,
                "old_email": old_email,
                "new_email": user.email,
            },
        )

        return {"message": f"Email successfully verified and updated to '{user.email}'."}

    async def update_user_status(
        self, actor: User, user_identifier: str | UUID, req: UserStatusUpdateRequest
    ) -> UserDetailOut:
        """Transition account status (ACTIVE, SUSPENDED, DISABLED) with safeguards."""
        user = await self._resolve_user(actor, user_identifier)

        if user.status == "SETUP_PENDING":
            raise ValidationError("Cannot manually alter status of an account in setup pending.")

        target_status = req.status
        if user.status == target_status:
            return await self.get_user_detail(actor, user.id)

        # Safeguards when transitioning away from ACTIVE to SUSPENDED or DISABLED
        if target_status in {"SUSPENDED", "DISABLED"}:
            # Rule A: Authenticated Admin cannot suspend or deactivate their own account
            if actor.id == user.id:
                raise AdminSelfProtectionError(
                    "You cannot suspend or deactivate your own administrator account. "
                    "Another organization administrator must manage this operation."
                )

            # Check if target user has built-in system ADMIN role and is currently ACTIVE
            user_roles = await self.ac_repo.get_user_roles(user.id)
            is_active_admin = (
                any(r.code == "ADMIN" and r.is_system for r in user_roles)
                and user.status == "ACTIVE"
            )

            if is_active_admin:
                target_org_id = user.organization_id or actor.organization_id
                if target_org_id is not None:
                    # Concurrency lock on organization row
                    await self.user_repo.lock_organization(target_org_id)

                # Revalidate actor authority inside the lock
                fresh_actor = await self.user_repo.get_user_by_id(actor.id)
                if fresh_actor is None or fresh_actor.status != "ACTIVE":
                    raise AuthorizationError("Actor account is no longer active.")
                actor_perms = await self.ac_repo.get_effective_permissions(actor.id)
                if "users.deactivate" not in actor_perms:
                    raise AuthorizationError("Actor lacks required 'users.deactivate' permission.")

                # Rule D: Recount active admins within target organization
                if target_org_id is not None:
                    active_admins = await self.user_repo.count_active_organization_admins(
                        target_org_id
                    )
                    if active_admins <= 1:
                        raise LastAdminProtectionError(
                            "This operation cannot be completed because the organization "
                            "must retain at least one active administrator."
                        )

            # Revoke all active sessions immediately
            await self.user_repo.revoke_all_user_sessions(user.id)

        old_status = user.status
        await self.user_repo.update_user(user, status=target_status)

        await self.user_repo.record_audit_log(
            event_code="USER_STATUS_CHANGED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=user.id,
            metadata={
                "organization_id": str(user.organization_id) if user.organization_id else None,
                "old_status": old_status,
                "new_status": target_status,
            },
        )

        return await self.get_user_detail(actor, user.id)

    async def assign_role(
        self, actor: User, user_identifier: str | UUID, role_code: str
    ) -> UserDetailOut:
        """Assign an active role to a user in the caller's organization."""
        user = await self._resolve_user(actor, user_identifier)

        await self.ac_service.assign_role_to_user(actor, user.id, role_code)

        await self.user_repo.record_audit_log(
            event_code="USER_ROLE_ASSIGNED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=user.id,
            metadata={
                "organization_id": str(user.organization_id) if user.organization_id else None,
                "role_code": role_code,
            },
        )

        return await self.get_user_detail(actor, user.id)

    async def revoke_role(
        self, actor: User, user_identifier: str | UUID, role_code: str
    ) -> UserDetailOut:
        """Revoke a role from a user in the caller's organization."""
        user = await self._resolve_user(actor, user_identifier)

        await self.ac_service.revoke_role_from_user(actor, user.id, role_code)

        await self.user_repo.record_audit_log(
            event_code="USER_ROLE_REVOKED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=user.id,
            metadata={
                "organization_id": str(user.organization_id) if user.organization_id else None,
                "role_code": role_code,
            },
        )

        return await self.get_user_detail(actor, user.id)

    async def get_my_profile(self, user: User) -> MyProfileOut:
        """Retrieve complete self-profile including org, department, and team memberships."""
        from sqlalchemy import select

        from app.modules.access_control.schemas import RoleOut
        from app.modules.identity.models import Organization, Team, TeamMembership

        # 1. Fetch fresh user entity
        db_user = await self.user_repo.get_user_by_id(user.id)
        if db_user is None:
            raise NotFoundError("User account not found.")

        # 2. Roles
        roles = await self.ac_repo.get_user_roles(db_user.id)
        role_outs = [
            RoleOut(
                id=r.id,
                code=r.code,
                name=r.name,
                description=r.description,
                is_system=r.is_system,
                is_active=r.is_active,
                organization_id=r.organization_id,
            )
            for r in roles
        ]

        # 3. Organization
        org_out = None
        if db_user.organization_id is not None:
            stmt = select(Organization).where(Organization.id == db_user.organization_id)
            res = await self.session.execute(stmt)
            org = res.scalar_one_or_none()
            if org is not None:
                org_out = MyOrganizationOut(
                    id=org.id,
                    organization_code=org.organization_code,
                    name=org.name,
                )

        # 4. Department
        dept_out = None
        if db_user.department_id is not None:
            dept = await self.user_repo.get_department(
                db_user.department_id, db_user.organization_id
            )
            if dept is not None:
                dept_out = MyDepartmentOut(
                    id=dept.id,
                    department_code=dept.department_code,
                    name=dept.name,
                )

        # 5. Teams
        team_outs = []
        stmt = (
            select(Team, TeamMembership)
            .join(TeamMembership, Team.id == TeamMembership.team_id)
            .where(
                TeamMembership.user_id == db_user.id,
                Team.organization_id == db_user.organization_id,
                Team.status != "ARCHIVED",
            )
            .order_by(Team.name)
        )
        team_res = await self.session.execute(stmt)
        for t, tm in team_res.all():
            is_lead = (t.team_lead_user_id == db_user.id) or (tm.membership_role == "LEAD")
            team_outs.append(
                MyTeamMembershipOut(
                    id=t.id,
                    team_code=t.team_code,
                    name=t.name,
                    membership_role=tm.membership_role,
                    is_team_lead=is_lead,
                    joined_at=tm.joined_at,
                )
            )

        shift_out, shift_status = await self._resolve_user_shift(db_user)

        return MyProfileOut(
            id=db_user.id,
            user_code=db_user.user_code,
            full_name=db_user.full_name,
            preferred_display_name=db_user.preferred_display_name,
            email=db_user.email,
            mobile_number=db_user.mobile_number,
            employee_id=db_user.employee_id,
            status=db_user.status,
            force_password_change=db_user.force_password_change,
            email_verified_at=db_user.email_verified_at,
            activated_at=db_user.activated_at,
            last_login_at=db_user.last_login_at,
            created_at=db_user.created_at,
            updated_at=db_user.updated_at,
            organization=org_out,
            department=dept_out,
            teams=team_outs,
            roles=role_outs,
            shift=shift_out,
            shift_resolution_status=shift_status,
        )
