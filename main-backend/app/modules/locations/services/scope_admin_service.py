"""Service for User Location Scope Administration."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthorizationError, NotFoundError
from app.modules.identity.models import AuditLog, User
from app.modules.locations.models.location import Location
from app.modules.locations.models.location_scope import UserLocationScope
from app.modules.locations.schemas.scope_admin import (
    AssignedScopeRootOut,
    UserLocationScopesOut,
    UserLocationScopesReplaceRequest,
)


class LocationScopeAdminService:
    """Service handling administration and mutation of user location scopes."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_user_scopes(
        self, target_user_id: UUID, actor: User
    ) -> UserLocationScopesOut:
        """Inspect the current location scope configuration for a target user."""
        stmt_user = select(User).where(User.id == target_user_id)
        if actor.organization_id is not None:
            stmt_user = stmt_user.where(User.organization_id == actor.organization_id)
        res_user = await self.session.execute(stmt_user)
        target_user = res_user.scalar_one_or_none()
        if target_user is None:
            raise NotFoundError(f"User '{target_user_id}' not found.")

        query = text(
            """
            SELECT s.location_id, l.location_code, l.name AS location_name,
                   t.code AS location_type, l.status
            FROM core.user_location_scopes s
            JOIN core.locations l ON s.location_id = l.id
            JOIN core.location_types t ON l.location_type_id = t.id
            WHERE s.user_id = :target_user_id
            ORDER BY s.created_at, l.name;
            """
        )
        res = await self.session.execute(query, {"target_user_id": target_user_id})
        rows = res.fetchall()

        if not rows:
            return UserLocationScopesOut(
                user_id=target_user_id,
                scope_mode="GLOBAL",
                scopes=[],
                scope_count=0,
            )

        assigned_scopes = [
            AssignedScopeRootOut(
                location_id=r[0],
                location_code=r[1],
                location_name=r[2],
                location_type=r[3],
                status=r[4],
            )
            for r in rows
        ]
        return UserLocationScopesOut(
            user_id=target_user_id,
            scope_mode="RESTRICTED",
            scopes=assigned_scopes,
            scope_count=len(assigned_scopes),
        )

    async def replace_user_scopes(
        self,
        target_user_id: UUID,
        payload: UserLocationScopesReplaceRequest,
        actor: User,
    ) -> UserLocationScopesOut:
        """Atomically set, replace, or clear location access scopes for a user."""
        # 1. Self-scope modification protection
        if target_user_id == actor.id:
            raise AuthorizationError(
                "Administrators cannot modify their own location scopes."
            )

        # 2. Serialize updates per target user via pessimistic row lock
        stmt_lock = (
            select(User)
            .where(User.id == target_user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if actor.organization_id is not None:
            stmt_lock = stmt_lock.where(User.organization_id == actor.organization_id)
        res_user = await self.session.execute(stmt_lock)
        target_user = res_user.scalar_one_or_none()
        if target_user is None:
            raise NotFoundError(f"User '{target_user_id}' not found.")

        # 3. Read previous scopes for audit logging
        stmt_prev = (
            select(UserLocationScope.location_id)
            .where(UserLocationScope.user_id == target_user_id)
            .order_by(UserLocationScope.location_id)
        )
        res_prev = await self.session.execute(stmt_prev)
        prev_ids = list(res_prev.scalars().all())
        prev_mode = "RESTRICTED" if prev_ids else "GLOBAL"

        # 4. If RESTRICTED, validate all requested location IDs exist
        if payload.scope_mode == "RESTRICTED":
            stmt_locs = select(Location.id).where(Location.id.in_(payload.location_ids))
            res_locs = await self.session.execute(stmt_locs)
            found_ids = set(res_locs.scalars().all())
            missing_ids = set(payload.location_ids) - found_ids
            if missing_ids:
                missing_str = ", ".join(str(i) for i in sorted(missing_ids, key=str))
                raise NotFoundError(f"Location(s) not found: {missing_str}")

        # 5. Delete existing scopes
        await self.session.execute(
            delete(UserLocationScope).where(UserLocationScope.user_id == target_user_id)
        )

        # 6. Insert new scopes (ordered by UUID to maintain deterministic order)
        if payload.scope_mode == "RESTRICTED":
            sorted_loc_ids = sorted(payload.location_ids, key=lambda x: str(x))
            for loc_id in sorted_loc_ids:
                new_scope = UserLocationScope(
                    user_id=target_user_id,
                    location_id=loc_id,
                    created_by_user_id=actor.id,
                )
                self.session.add(new_scope)

        await self.session.flush()

        # 7. Write audit log
        added_ids = sorted(set(payload.location_ids) - set(prev_ids), key=str)
        removed_ids = sorted(set(prev_ids) - set(payload.location_ids), key=str)
        audit = AuditLog(
            event_code="USER_LOCATION_SCOPES_UPDATED",
            actor_user_id=actor.id,
            target_type="user",
            target_id=target_user_id,
            metadata_={
                "actor_user_id": str(actor.id),
                "target_user_id": str(target_user_id),
                "previous_scope_mode": prev_mode,
                "previous_location_ids": [str(i) for i in prev_ids],
                "new_scope_mode": payload.scope_mode,
                "new_location_ids": [str(i) for i in payload.location_ids],
                "added_location_ids": [str(i) for i in added_ids],
                "removed_location_ids": [str(i) for i in removed_ids],
            },
        )
        self.session.add(audit)
        await self.session.flush()

        # 8. Return fresh representation
        return await self.get_user_scopes(target_user_id, actor)

