"""Database repository operations for access control and RBAC."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import delete, distinct, func, or_, select

from app.modules.access_control.models import Permission, Role, RolePermission, UserRole
from app.modules.identity.models import AuditLog, Organization, User

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


class AccessControlRepository:
    """Data access layer for roles, permissions, and user role assignments."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_effective_permissions(self, user_id: UUID) -> set[str]:
        """Return the set of permission codes granted to the user across all active roles."""
        stmt = (
            select(Permission.code)
            .join(RolePermission, Permission.id == RolePermission.permission_id)
            .join(UserRole, RolePermission.role_id == UserRole.role_id)
            .join(Role, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id, Role.is_active.is_(True))
        )
        res = await self.session.execute(stmt)
        return set(res.scalars().all())

    async def get_user_roles(self, user_id: UUID) -> list[Role]:
        """Return all active roles assigned to the user."""
        stmt = (
            select(Role)
            .join(UserRole, Role.id == UserRole.role_id)
            .where(UserRole.user_id == user_id, Role.is_active.is_(True))
            .order_by(Role.code)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_all_roles(self, organization_id: UUID | None = None) -> list[Role]:
        """Return active system roles, plus active custom roles for the specified organization."""
        if organization_id is not None:
            stmt = (
                select(Role)
                .where(
                    Role.is_active.is_(True),
                    or_(Role.organization_id.is_(None), Role.organization_id == organization_id),
                )
                .order_by(Role.is_system.desc(), Role.name)
            )
        else:
            stmt = (
                select(Role)
                .where(Role.is_active.is_(True), Role.organization_id.is_(None))
                .order_by(Role.code)
            )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_all_permissions(self) -> list[Permission]:
        """Return all permissions ordered by module and code."""
        stmt = select(Permission).order_by(Permission.module_code, Permission.code)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_role_by_code(self, code: str, organization_id: UUID | None = None) -> Role | None:
        """Find a role by code (either global system role or org-scoped custom role)."""
        if organization_id is not None:
            stmt = select(Role).where(
                Role.code == code,
                or_(Role.organization_id.is_(None), Role.organization_id == organization_id),
            )
        else:
            stmt = select(Role).where(Role.code == code, Role.organization_id.is_(None))
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_role_by_id(self, role_id: UUID, organization_id: UUID | None = None) -> Role | None:
        """Find a role by ID, optionally verifying it is either system-wide or within the organization."""
        if organization_id is not None:
            stmt = select(Role).where(
                Role.id == role_id,
                or_(Role.organization_id.is_(None), Role.organization_id == organization_id),
            )
        else:
            stmt = select(Role).where(Role.id == role_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_role_by_name(self, name: str, organization_id: UUID) -> Role | None:
        """Find a custom role by case-insensitive name within an organization."""
        stmt = select(Role).where(
            Role.organization_id == organization_id,
            func.lower(Role.name) == func.lower(name.strip()),
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_role_permissions(self, role_id: UUID) -> list[Permission]:
        """Return all permissions associated with a given role."""
        stmt = (
            select(Permission)
            .join(RolePermission, Permission.id == RolePermission.permission_id)
            .where(RolePermission.role_id == role_id)
            .order_by(Permission.module_code, Permission.code)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_permissions_by_codes(self, codes: list[str]) -> list[Permission]:
        """Fetch permission objects corresponding to the provided codes."""
        if not codes:
            return []
        stmt = select(Permission).where(Permission.code.in_(codes))
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def create_role(
        self,
        name: str,
        code: str,
        organization_id: UUID,
        description: str | None = None,
    ) -> Role:
        """Persist a new organization-scoped custom role."""
        role = Role(
            name=name,
            code=code,
            organization_id=organization_id,
            description=description,
            is_system=False,
            is_active=True,
        )
        self.session.add(role)
        await self.session.flush()
        return role

    async def set_role_permissions(self, role_id: UUID, permission_ids: list[UUID]) -> None:
        """Replace all permission grants for a role transactionally."""
        await self.session.execute(
            delete(RolePermission).where(RolePermission.role_id == role_id)
        )
        for pid in permission_ids:
            self.session.add(RolePermission(role_id=role_id, permission_id=pid))
        await self.session.flush()

    async def count_role_assignments(self, role_id: UUID) -> int:
        """Count how many users currently hold this role."""
        stmt = select(func.count()).select_from(UserRole).where(UserRole.role_id == role_id)
        res = await self.session.execute(stmt)
        return int(res.scalar_one() or 0)

    async def has_user_role(self, user_id: UUID, role_id: UUID) -> bool:
        """Check if a specific role is currently assigned to a user."""
        stmt = select(UserRole).where(UserRole.user_id == user_id, UserRole.role_id == role_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none() is not None

    async def get_user_by_id(self, user_id: UUID) -> User | None:
        """Fetch user by ID."""
        stmt = select(User).where(User.id == user_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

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

    async def assign_role(
        self,
        user_id: UUID,
        role_id: UUID,
        assigned_by_user_id: UUID | None = None,
    ) -> UserRole:
        """Assign a role to a user."""
        user_role = UserRole(
            user_id=user_id,
            role_id=role_id,
            assigned_by_user_id=assigned_by_user_id,
        )
        self.session.add(user_role)
        await self.session.flush()
        return user_role

    async def remove_role(self, user_id: UUID, role_id: UUID) -> bool:
        """Remove a role assignment from a user."""
        stmt = select(UserRole).where(UserRole.user_id == user_id, UserRole.role_id == role_id)
        res = await self.session.execute(stmt)
        user_role = res.scalar_one_or_none()
        if user_role is not None:
            await self.session.delete(user_role)
            await self.session.flush()
            return True
        return False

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
