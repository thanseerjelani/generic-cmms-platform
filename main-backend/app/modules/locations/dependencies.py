"""FastAPI dependencies and reusable authorization helpers for Location Management."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    AuthorizationError,
    ConflictError,
    NotFoundError,
)
from app.database.session import _get_db_session
from app.modules.access_control.dependencies import get_current_user
from app.modules.identity.models import User
from app.modules.locations.repositories.location_repository import LocationRepository


@dataclass
class LocationScopeContext:
    """Encapsulates the location data-scope context for the authenticated caller."""

    user_id: UUID
    is_global: bool
    assigned_scope_ids: list[UUID] = field(default_factory=list)
    effective_scope_root_ids: list[UUID] = field(default_factory=list)


async def get_location_scope_context(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
) -> LocationScopeContext:
    """Resolve the location access scope state for the current authenticated user."""
    repo = LocationRepository(session)
    is_global = await repo.is_user_globally_scoped(current_user.id)
    if is_global:
        return LocationScopeContext(
            user_id=current_user.id,
            is_global=True,
            assigned_scope_ids=[],
            effective_scope_root_ids=[],
        )

    assigned_ids = await repo.get_user_assigned_scope_ids(current_user.id)
    effective_roots = await repo.get_user_effective_scope_root_ids(current_user.id)
    return LocationScopeContext(
        user_id=current_user.id,
        is_global=False,
        assigned_scope_ids=assigned_ids,
        effective_scope_root_ids=effective_roots,
    )


async def assert_location_in_scope(
    location_id: UUID,
    user_id: UUID,
    session: AsyncSession,
) -> None:
    """Assert that a location is within the user's data access scope.

    Raises NotFoundError (404) if the location does not exist or falls outside
    the user's assigned scope (to prevent information leakage).
    """
    repo = LocationRepository(session)
    location = await repo.get_by_id(location_id)
    if not location:
        raise NotFoundError(f"Location '{location_id}' not found.")

    in_scope = await repo.is_location_in_user_scope(user_id, location_id)
    if not in_scope:
        raise NotFoundError(f"Location '{location_id}' not found.")


async def assert_parent_location_in_scope(
    parent_location_id: UUID,
    user_id: UUID,
    session: AsyncSession,
) -> None:
    """Assert that a proposed parent location is within the user's scope.

    Raises AuthorizationError (403) if outside scope, or NotFoundError (404)
    if parent does not exist.
    """
    repo = LocationRepository(session)
    parent = await repo.get_by_id(parent_location_id)
    if not parent:
        raise NotFoundError(f"Parent location '{parent_location_id}' not found.")

    in_scope = await repo.is_location_in_user_scope(user_id, parent_location_id)
    if not in_scope:
        raise AuthorizationError("Parent location is outside user access scope.")


async def validate_can_create_location(
    user_id: UUID,
    parent_location_id: UUID | None,
    session: AsyncSession,
) -> None:
    """Validate location creation constraints for scoped and global users.

    Rules:
    - GLOBAL users may create root locations (parent_location_id is None).
    - RESTRICTED users cannot create installation-level root locations (403 Forbidden).
    - RESTRICTED users may create children only under an accessible ACTIVE parent.
    """
    repo = LocationRepository(session)
    is_global = await repo.is_user_globally_scoped(user_id)

    if is_global:
        if parent_location_id is not None:
            parent = await repo.get_by_id(parent_location_id)
            if not parent:
                raise NotFoundError(f"Parent location '{parent_location_id}' not found.")
            if parent.status != "ACTIVE":
                raise ConflictError("Parent location must be ACTIVE.")
        return

    # Restricted user
    if parent_location_id is None:
        raise AuthorizationError("Restricted users cannot create root locations.")

    parent = await repo.get_by_id(parent_location_id)
    if not parent:
        raise NotFoundError(f"Parent location '{parent_location_id}' not found.")

    in_scope = await repo.is_location_in_user_scope(user_id, parent_location_id)
    if not in_scope:
        raise AuthorizationError("Parent location is outside user access scope.")

    if parent.status != "ACTIVE":
        raise ConflictError("Parent location must be ACTIVE.")


async def validate_can_move_location(
    user_id: UUID,
    location_id: UUID,
    new_parent_id: UUID | None,
    session: AsyncSession,
) -> None:
    """Validate location movement constraints for scoped and global users.

    Rules:
    - The moving location must be within the caller's scope (404 if not found/out of scope).
    - RESTRICTED users cannot move a location to the root level (new_parent_id is None -> 403).
    - The proposed parent must be within the caller's scope (403 if out of scope).
    - The proposed parent must be ACTIVE (422 if not active).
    """
    repo = LocationRepository(session)
    is_global = await repo.is_user_globally_scoped(user_id)

    # 1. Moving location existence and scope
    location = await repo.get_by_id(location_id)
    if not location:
        raise NotFoundError(f"Location '{location_id}' not found.")

    if not is_global:
        in_scope = await repo.is_location_in_user_scope(user_id, location_id)
        if not in_scope:
            raise NotFoundError(f"Location '{location_id}' not found.")

        # 2. Existing parent boundary check:
        # A restricted user cannot move a location whose current parent is outside their scope
        # (e.g. moving an assigned scope root whose parent is outside scope).
        if location.parent_location_id is None or not (
            await repo.is_location_in_user_scope(user_id, location.parent_location_id)
        ):
            raise AuthorizationError(
                "Cannot move location: existing parent is outside user access scope."
            )

        # 3. Cannot move to root level
        if new_parent_id is None:
            raise AuthorizationError("Restricted users cannot move locations to the root level.")

        # 4. Proposed parent must be within scope
        parent_in_scope = await repo.is_location_in_user_scope(user_id, new_parent_id)
        if not parent_in_scope:
            raise AuthorizationError("Target parent location is outside user access scope.")

    # 4. Target parent existence and status check
    if new_parent_id is not None:
        target_parent = await repo.get_by_id(new_parent_id)
        if not target_parent:
            raise NotFoundError(f"Target parent location '{new_parent_id}' not found.")
        if target_parent.status != "ACTIVE":
            raise ConflictError("Target parent location must be ACTIVE.")


def require_location_scope(location_id_param: str = "location_id") -> Callable:
    """FastAPI dependency factory asserting that location_id is within caller's scope."""

    async def dependency(
        request: Request,
        current_user: Annotated[User, Depends(get_current_user)],
        session: Annotated[AsyncSession, Depends(_get_db_session)],
    ) -> None:
        raw_id = request.path_params.get(location_id_param)
        if not raw_id:
            return
        try:
            loc_id = UUID(str(raw_id))
        except ValueError:
            return
        await assert_location_in_scope(loc_id, current_user.id, session)

    return dependency
