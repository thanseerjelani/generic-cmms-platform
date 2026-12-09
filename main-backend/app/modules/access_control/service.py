"""Business service for RBAC role assignment, revocation, and custom role lifecycle."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING
from uuid import UUID

from app.core.exceptions import (
    AdminSelfProtectionError,
    AuthorizationError,
    ConflictError,
    LastAdminProtectionError,
    NotFoundError,
    ValidationError,
)
from app.modules.access_control.policy_engine import (
    check_role_assignability,
    check_role_revocability,
    is_role_assignable,
)
from app.modules.access_control.repository import AccessControlRepository
from app.modules.access_control.schemas import (
    RoleCreateRequest,
    RoleCreateResponse,
    RoleDetailOut,
    RoleUpdateRequest,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from app.modules.access_control.models import Permission
    from app.modules.identity.models import User


def generate_role_code(name: str) -> str:
    """Generate a valid, standardized role code from a display name."""
    cleaned = re.sub(r"[\s\-]+", "_", name.strip().upper())
    cleaned = re.sub(r"[^A-Z0-9_]", "", cleaned)
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    if len(cleaned) < 2:
        cleaned = f"ROLE_{cleaned}" if cleaned else "CUSTOM_ROLE"
    return cleaned[:50]


class AccessControlService:
    """Service handling roles, custom role management, and safe assignment boundaries."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = AccessControlRepository(session)

    async def create_custom_role(
        self,
        actor: User,
        req: RoleCreateRequest,
    ) -> RoleCreateResponse:
        """Create an organization-scoped custom role either from scratch or from a built-in template."""
        if not actor.organization_id:
            raise AuthorizationError("Actor must belong to an organization to create custom roles.")

        code = req.code or generate_role_code(req.name)

        # 1. Ensure code does not clash with system roles
        system_role = await self.repo.get_role_by_code(code)
        if system_role is not None and system_role.is_system:
            raise ConflictError(f"Role code '{code}' conflicts with a system role.")

        # 2. Ensure code is unique within the organization
        existing_org_role = await self.repo.get_role_by_code(code, organization_id=actor.organization_id)
        if existing_org_role is not None and existing_org_role.organization_id == actor.organization_id:
            raise ConflictError(f"Role code '{code}' already exists in this organization.")

        # 3. Ensure name is unique within the organization (case-insensitive)
        existing_name = await self.repo.get_role_by_name(req.name, actor.organization_id)
        if existing_name is not None:
            raise ConflictError(f"A role with name '{req.name}' already exists in this organization.")

        eligible_perms: list[Permission] = []
        excluded_permissions: list[str] = []

        if req.template_role_code is not None:
            # Creation mode B: Template snapshot copy
            template_code = req.template_role_code.strip().upper()
            template_role = await self.repo.get_role_by_code(template_code)
            if template_role is None or not template_role.is_system:
                raise NotFoundError(f"Built-in template role '{template_code}' does not exist.")

            template_perms = await self.repo.get_role_permissions(template_role.id)
            eligible_perms = [p for p in template_perms if p.assignable_to_custom_roles]
            excluded_permissions = [p.code for p in template_perms if not p.assignable_to_custom_roles]
        else:
            # Creation mode A: From scratch
            requested_codes = req.permission_codes or []
            if requested_codes:
                found_perms = await self.repo.get_permissions_by_codes(requested_codes)
                found_codes = {p.code for p in found_perms}
                unknown = set(requested_codes) - found_codes
                if unknown:
                    raise ValidationError(
                        f"Unknown permission codes: {', '.join(sorted(unknown))}"
                    )
                if not role.is_system:
                    restricted = [p.code for p in found_perms if not p.assignable_to_custom_roles]
                    if restricted:
                        raise ValidationError(
                            f"The following permissions are restricted and cannot be assigned to custom roles: {', '.join(sorted(restricted))}"
                        )
                eligible_perms = found_perms

        # 4. Transactionally create role and snapshot copy role permissions
        role = await self.repo.create_role(
            name=req.name,
            code=code,
            organization_id=actor.organization_id,
            description=req.description,
        )
        if eligible_perms:
            await self.repo.set_role_permissions(role.id, [p.id for p in eligible_perms])

        # 5. Audit log
        event_code = "ROLE_CREATED_FROM_TEMPLATE" if req.template_role_code else "ROLE_CREATED"
        audit_meta = {
            "name": role.name,
            "code": role.code,
            "organization_id": str(actor.organization_id),
            "permission_codes": [p.code for p in eligible_perms],
        }
        if req.template_role_code:
            audit_meta["template_role_code"] = req.template_role_code.strip().upper()
            audit_meta["excluded_permissions"] = excluded_permissions

        await self.repo.record_audit_log(
            event_code=event_code,
            actor_user_id=actor.id,
            target_type="role",
            target_id=role.id,
            metadata=audit_meta,
        )

        actor_roles = await self.repo.get_user_roles(actor.id)
        actor_role_codes = {r.code for r in actor_roles}
        actor_perms = await self.repo.get_effective_permissions(actor.id)
        assignable = is_role_assignable(
            actor_role_codes,
            role.code,
            actor_perms,
            target_is_custom=(not role.is_system),
        )

        return RoleCreateResponse(
            id=role.id,
            code=role.code,
            name=role.name,
            description=role.description,
            is_system=role.is_system,
            is_active=role.is_active,
            is_assignable=assignable,
            organization_id=role.organization_id,
            permission_codes=[p.code for p in eligible_perms],
            excluded_permissions=excluded_permissions,
        )

    async def get_role_detail(self, actor: User, role_id: UUID) -> RoleDetailOut:
        """Fetch role detail including permissions within caller's organizational scope."""
        role = await self.repo.get_role_by_id(role_id, organization_id=actor.organization_id)
        if role is None:
            raise NotFoundError("Role not found.")

        perms = await self.repo.get_role_permissions(role.id)
        actor_roles = await self.repo.get_user_roles(actor.id)
        actor_role_codes = {r.code for r in actor_roles}
        actor_perms = await self.repo.get_effective_permissions(actor.id)
        assignable = is_role_assignable(
            actor_role_codes,
            role.code,
            actor_perms,
            target_is_custom=(not role.is_system),
        )

        return RoleDetailOut(
            id=role.id,
            code=role.code,
            name=role.name,
            description=role.description,
            is_system=role.is_system,
            is_active=role.is_active,
            is_assignable=assignable,
            organization_id=role.organization_id,
            permission_codes=[p.code for p in perms],
        )

    async def update_custom_role(
        self,
        actor: User,
        role_id: UUID,
        req: RoleUpdateRequest,
    ) -> RoleDetailOut:
        """Update mutable fields and permission grants of a built-in or organization custom role."""
        if not actor.organization_id:
            raise AuthorizationError("Actor must belong to an organization.")

        role = await self.repo.get_role_by_id(role_id, organization_id=actor.organization_id)
        if role is None:
            raise NotFoundError("Role not found.")

        if not role.is_system and role.organization_id != actor.organization_id:
            raise NotFoundError("Role not found.")

        before_meta = {
            "name": role.name,
            "description": role.description,
        }

        if req.name is not None and req.name.strip() != role.name:
            existing_name = await self.repo.get_role_by_name(req.name, actor.organization_id)
            if existing_name is not None and existing_name.id != role.id:
                raise ConflictError(f"A role with name '{req.name}' already exists in this organization.")
            role.name = req.name.strip()

        if req.description is not None:
            role.description = req.description

        perms_changed = False
        old_codes: list[str] = []
        new_codes: list[str] = []

        if req.permission_codes is not None:
            perms_changed = True
            current_perms = await self.repo.get_role_permissions(role.id)
            old_codes = [p.code for p in current_perms]

            if req.permission_codes:
                found_perms = await self.repo.get_permissions_by_codes(req.permission_codes)
                found_codes = {p.code for p in found_perms}
                unknown = set(req.permission_codes) - found_codes
                if unknown:
                    raise ValidationError(
                        f"Unknown permission codes: {', '.join(sorted(unknown))}"
                    )
                if not role.is_system:
                    restricted = [p.code for p in found_perms if not p.assignable_to_custom_roles]
                    if restricted:
                        raise ValidationError(
                            f"The following permissions are restricted and cannot be assigned to custom roles: {', '.join(sorted(restricted))}"
                        )
                new_codes = [p.code for p in found_perms]
                await self.repo.set_role_permissions(role.id, [p.id for p in found_perms])
            else:
                await self.repo.set_role_permissions(role.id, [])

        after_meta = {
            "name": role.name,
            "description": role.description,
        }

        await self.repo.record_audit_log(
            event_code="ROLE_UPDATED",
            actor_user_id=actor.id,
            target_type="role",
            target_id=role.id,
            metadata={
                "organization_id": str(actor.organization_id),
                "before": before_meta,
                "after": after_meta,
            },
        )

        if perms_changed:
            await self.repo.record_audit_log(
                event_code="ROLE_PERMISSIONS_CHANGED",
                actor_user_id=actor.id,
                target_type="role",
                target_id=role.id,
                metadata={
                    "organization_id": str(actor.organization_id),
                    "old_permissions": old_codes,
                    "new_permissions": new_codes,
                },
            )

        updated_perms = await self.repo.get_role_permissions(role.id)
        actor_roles = await self.repo.get_user_roles(actor.id)
        actor_role_codes = {r.code for r in actor_roles}
        actor_perms = await self.repo.get_effective_permissions(actor.id)
        assignable = is_role_assignable(
            actor_role_codes,
            role.code,
            actor_perms,
            target_is_custom=(not role.is_system),
        )

        return RoleDetailOut(
            id=role.id,
            code=role.code,
            name=role.name,
            description=role.description,
            is_system=role.is_system,
            is_active=role.is_active,
            is_assignable=assignable,
            organization_id=role.organization_id,
            permission_codes=[p.code for p in updated_perms],
        )

    async def deactivate_custom_role(self, actor: User, role_id: UUID) -> dict[str, str]:
        """Safely deactivate a custom role, blocking if assigned to any user or pending invite."""
        if not actor.organization_id:
            raise AuthorizationError("Actor must belong to an organization.")

        role = await self.repo.get_role_by_id(role_id, organization_id=actor.organization_id)
        if role is None:
            raise NotFoundError("Role not found.")

        if role.is_system:
            raise ConflictError("System roles cannot be deactivated.")

        if role.organization_id != actor.organization_id:
            raise NotFoundError("Role not found.")

        assignments = await self.repo.count_role_assignments(role.id)
        if assignments > 0:
            raise ConflictError(
                f"Cannot deactivate role '{role.name}' because it is assigned to "
                f"{assignments} user(s) or pending invitation(s). Remove or reassign all "
                "assignments before deactivating."
            )

        role.is_active = False

        await self.repo.record_audit_log(
            event_code="ROLE_DEACTIVATED",
            actor_user_id=actor.id,
            target_type="role",
            target_id=role.id,
            metadata={
                "name": role.name,
                "code": role.code,
                "organization_id": str(actor.organization_id),
            },
        )

        return {"message": f"Role '{role.name}' has been successfully deactivated."}

    async def assign_role_to_user(
        self,
        actor: User,
        target_user_id: UUID,
        role_code: str,
    ) -> None:
        """Assign an active role to a target user with hierarchy and organization isolation checks."""
        # Find role by code or ID
        role = await self.repo.get_role_by_code(role_code, organization_id=actor.organization_id)
        if role is None:
            try:
                role_uuid = UUID(role_code)
                role = await self.repo.get_role_by_id(role_uuid, organization_id=actor.organization_id)
            except (ValueError, TypeError):
                pass

        if role is None or not role.is_active:
            raise NotFoundError(f"Role '{role_code}' does not exist or is inactive.")

        # Ensure cross-organization role assignment is blocked
        if not role.is_system and role.organization_id != actor.organization_id:
            raise NotFoundError("Role does not belong to your organization.")

        actor_roles = await self.repo.get_user_roles(actor.id)
        actor_role_codes = {r.code for r in actor_roles}
        actor_perms = await self.repo.get_effective_permissions(actor.id)

        # Enforce assignability rules
        check_role_assignability(
            actor_role_codes,
            role.code,
            actor_perms,
            target_is_custom=(not role.is_system),
        )

        # Check if already assigned
        if await self.repo.has_user_role(target_user_id, role.id):
            raise ConflictError(f"Role '{role.name}' is already assigned to this user.")

        await self.repo.assign_role(
            user_id=target_user_id,
            role_id=role.id,
            assigned_by_user_id=actor.id,
        )

    async def revoke_role_from_user(
        self,
        actor: User,
        target_user_id: UUID,
        role_code: str,
    ) -> None:
        """Revoke a role from a user, enforcing boundary rules and last-Admin protection."""
        role = await self.repo.get_role_by_code(role_code, organization_id=actor.organization_id)
        if role is None:
            try:
                role_uuid = UUID(role_code)
                role = await self.repo.get_role_by_id(role_uuid, organization_id=actor.organization_id)
            except (ValueError, TypeError):
                pass

        if role is None:
            raise NotFoundError(f"Role '{role_code}' does not exist.")

        if not role.is_system and role.organization_id != actor.organization_id:
            raise NotFoundError("Role does not belong to your organization.")

        actor_roles = await self.repo.get_user_roles(actor.id)
        actor_role_codes = {r.code for r in actor_roles}
        actor_perms = await self.repo.get_effective_permissions(actor.id)

        # Enforce revocation boundary rules
        check_role_revocability(
            actor_role_codes,
            role.code,
            actor_perms,
            target_is_custom=(not role.is_system),
        )

        # Built-in ADMIN protection rules
        if role.code == "ADMIN" and role.is_system:
            # Rule B: Admin cannot revoke their own built-in ADMIN role
            if actor.id == target_user_id:
                raise AdminSelfProtectionError(
                    "You cannot remove your own built-in ADMIN role. Another organization administrator must perform this operation."
                )

            # Target user must be fetched to obtain organization_id and verify current active status
            target_user = await self.repo.get_user_by_id(target_user_id)
            if target_user is None:
                raise NotFoundError("User not found.")

            target_org_id = target_user.organization_id or actor.organization_id
            if target_org_id is not None:
                # Concurrency lock on organization row
                await self.repo.lock_organization(target_org_id)

            # Revalidate actor authority inside the lock
            fresh_actor = await self.repo.get_user_by_id(actor.id)
            if fresh_actor is None or fresh_actor.status != "ACTIVE":
                raise AuthorizationError("Actor account is no longer active.")
            fresh_actor_perms = await self.repo.get_effective_permissions(actor.id)
            if "users.assign_roles" not in fresh_actor_perms:
                raise AuthorizationError("Actor lacks required 'users.assign_roles' permission.")

            # Rule D: Check authoritative active admin count within target organization
            if target_user.status == "ACTIVE" and target_org_id is not None:
                active_admin_count = await self.repo.count_active_organization_admins(target_org_id)
                if active_admin_count <= 1:
                    raise LastAdminProtectionError(
                        "This operation cannot be completed because the organization must retain at least one active administrator."
                    )

        removed = await self.repo.remove_role(user_id=target_user_id, role_id=role.id)
        if not removed:
            raise NotFoundError(f"User does not hold the '{role.name}' role.")
