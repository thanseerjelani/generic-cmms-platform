"""Business service for Location Types and Transition Matrix management."""

from __future__ import annotations

from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.modules.locations.repositories.location_type_repository import (
    LocationTypeRepository,
)
from app.modules.locations.schemas.location_type import (
    LocationTypeCreateRequest,
    LocationTypeOut,
    LocationTypeUpdateRequest,
    TransitionMatrixOut,
    TransitionMatrixUpdateRequest,
    TransitionPair,
)

if TYPE_CHECKING:
    from app.modules.identity.models import User


class LocationTypeService:
    """Service orchestrating location type definitions and allowed transitions."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = LocationTypeRepository(session)

    async def list_types(self, include_inactive: bool = True) -> list[LocationTypeOut]:
        """List all location types and their allowed child transitions."""
        types = await self.repo.get_all(include_inactive=include_inactive)
        out_list: list[LocationTypeOut] = []
        for t in types:
            child_ids = [tr.child_type_id for tr in t.allowed_child_transitions]
            out = LocationTypeOut(
                id=t.id,
                code=t.code,
                name=t.name,
                description=t.description,
                is_root_type=t.is_root_type,
                is_site_level=t.is_site_level,
                is_active=t.is_active,
                sort_order=t.sort_order,
                allowed_child_type_ids=child_ids,
            )
            out_list.append(out)
        return out_list

    async def get_type(self, type_id: UUID) -> LocationTypeOut:
        """Retrieve detailed location type metadata."""
        t = await self.repo.get_by_id(type_id)
        if t is None:
            raise NotFoundError("Location type not found.")
        child_ids = [tr.child_type_id for tr in t.allowed_child_transitions]
        return LocationTypeOut(
            id=t.id,
            code=t.code,
            name=t.name,
            description=t.description,
            is_root_type=t.is_root_type,
            is_site_level=t.is_site_level,
            is_active=t.is_active,
            sort_order=t.sort_order,
            allowed_child_type_ids=child_ids,
        )

    async def create_type(
        self,
        payload: LocationTypeCreateRequest,
        actor: User,
    ) -> LocationTypeOut:
        """Create a new location type."""
        code = payload.code.strip().upper()
        existing = await self.repo.get_by_code(code)
        if existing is not None:
            raise ConflictError(f"Location type with code '{code}' already exists.")

        t = await self.repo.create_type(
            code=code,
            name=payload.name,
            description=payload.description,
            is_root_type=payload.is_root_type,
            is_site_level=payload.is_site_level,
            is_active=payload.is_active,
            sort_order=payload.sort_order,
        )

        await self.repo.record_audit_log(
            event_code="LOCATION_TYPE_CREATED",
            actor_user_id=actor.id,
            target_id=t.id,
            metadata={
                "code": t.code,
                "name": t.name,
                "is_root_type": t.is_root_type,
                "is_site_level": t.is_site_level,
            },
        )

        return LocationTypeOut(
            id=t.id,
            code=t.code,
            name=t.name,
            description=t.description,
            is_root_type=t.is_root_type,
            is_site_level=t.is_site_level,
            is_active=t.is_active,
            sort_order=t.sort_order,
            allowed_child_type_ids=[],
        )

    async def update_type(
        self,
        type_id: UUID,
        payload: LocationTypeUpdateRequest,
        actor: User,
    ) -> LocationTypeOut:
        """Update mutable fields of a location type.

        Guards is_site_level: immutable once locations of that type exist.
        """
        t = await self.repo.get_by_id(type_id)
        if t is None:
            raise NotFoundError("Location type not found.")

        before_meta = {
            "name": t.name,
            "description": t.description,
            "is_root_type": t.is_root_type,
            "is_site_level": t.is_site_level,
            "is_active": t.is_active,
            "sort_order": t.sort_order,
        }

        # Guard: is_site_level cannot be changed once locations exist
        if payload.is_site_level is not None and payload.is_site_level != t.is_site_level:
            has_locs = await self.repo.has_locations(t.id)
            if has_locs:
                raise ConflictError(
                    f"Changing 'is_site_level' on location type '{t.code}' is rejected "
                    "because locations of this type already exist."
                )
            t.is_site_level = payload.is_site_level

        if payload.name is not None:
            t.name = payload.name.strip()
        if payload.description is not None:
            t.description = payload.description
        if payload.is_root_type is not None:
            t.is_root_type = payload.is_root_type
        if payload.is_active is not None:
            t.is_active = payload.is_active
        if payload.sort_order is not None:
            t.sort_order = payload.sort_order

        after_meta = {
            "name": t.name,
            "description": t.description,
            "is_root_type": t.is_root_type,
            "is_site_level": t.is_site_level,
            "is_active": t.is_active,
            "sort_order": t.sort_order,
        }

        await self.repo.record_audit_log(
            event_code="LOCATION_TYPE_UPDATED",
            actor_user_id=actor.id,
            target_id=t.id,
            metadata={"before": before_meta, "after": after_meta},
        )

        child_ids = [tr.child_type_id for tr in t.allowed_child_transitions]
        return LocationTypeOut(
            id=t.id,
            code=t.code,
            name=t.name,
            description=t.description,
            is_root_type=t.is_root_type,
            is_site_level=t.is_site_level,
            is_active=t.is_active,
            sort_order=t.sort_order,
            allowed_child_type_ids=child_ids,
        )

    async def get_transition_matrix(self) -> TransitionMatrixOut:
        """Fetch all types and permitted parent-child transitions."""
        types_out = await self.list_types(include_inactive=True)
        transitions = await self.repo.get_transitions()
        pair_outs = [
            TransitionPair(
                parent_type_id=tr.parent_type_id,
                child_type_id=tr.child_type_id,
            )
            for tr in transitions
        ]
        return TransitionMatrixOut(transitions=pair_outs, types=types_out)

    async def update_transition_matrix(
        self,
        payload: TransitionMatrixUpdateRequest,
        actor: User,
    ) -> TransitionMatrixOut:
        """Replace the transition matrix with validation against existing types."""
        # 1. Validate all referenced type IDs exist
        all_types = await self.repo.get_all(include_inactive=True)
        valid_ids = {t.id for t in all_types}

        unique_pairs: set[tuple[UUID, UUID]] = set()
        for p in payload.transitions:
            if p.parent_type_id not in valid_ids:
                raise ValidationError(
                    f"Invalid transition: parent_type_id '{p.parent_type_id}' does not exist."
                )
            if p.child_type_id not in valid_ids:
                raise ValidationError(
                    f"Invalid transition: child_type_id '{p.child_type_id}' does not exist."
                )
            unique_pairs.add((p.parent_type_id, p.child_type_id))

        # 2. Update transitions atomically
        pair_list = sorted(unique_pairs)
        await self.repo.set_transitions(pair_list)

        # 3. Audit trail
        await self.repo.record_audit_log(
            event_code="LOCATION_TRANSITIONS_UPDATED",
            actor_user_id=actor.id,
            metadata={"transition_count": len(pair_list)},
        )

        return await self.get_transition_matrix()

