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
from app.modules.locations.services.configuration import (
    acquire_hierarchy_exclusive_lock,
    is_multi_site_enabled,
)

if TYPE_CHECKING:
    from app.modules.identity.models import User


class LocationTypeService:
    """Service orchestrating location type definitions and allowed transitions."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = LocationTypeRepository(session)

    async def list_types(self, include_inactive: bool = True) -> list[LocationTypeOut]:
        """List operational location types and their allowed child transitions.

        When multi-site is disabled (default), SITE is excluded from the operational
        catalogue regardless of include_inactive, and PLANT is marked as the root type.
        """
        multi_site = await is_multi_site_enabled(self.session)
        types = await self.repo.get_all(include_inactive=include_inactive)

        if not multi_site:
            types = [t for t in types if t.code.upper() != "SITE"]

        visible_type_ids = {t.id for t in types}
        out_list: list[LocationTypeOut] = []
        for t in types:
            child_ids = [
                tr.child_type_id
                for tr in t.allowed_child_transitions
                if tr.child_type_id in visible_type_ids
            ]

            # Effective root capability metadata
            if not multi_site:
                effective_is_root = (t.code.upper() == "PLANT")
            else:
                effective_is_root = (t.code.upper() == "SITE")

            out = LocationTypeOut(
                id=t.id,
                code=t.code,
                name=t.name,
                description=t.description,
                is_root_type=effective_is_root,
                is_site_level=t.is_site_level,
                is_active=t.is_active,
                sort_order=t.sort_order,
                allowed_child_type_ids=child_ids,
            )
            out_list.append(out)
        return out_list

    async def get_type(self, type_id: UUID) -> LocationTypeOut:
        """Retrieve detailed location type metadata."""
        multi_site = await is_multi_site_enabled(self.session)
        t = await self.repo.get_by_id(type_id)
        if t is None or (not multi_site and t.code.upper() == "SITE"):
            raise NotFoundError("Location type not found.")

        all_types = await self.repo.get_all(include_inactive=True)
        if not multi_site:
            visible_type_ids = {vt.id for vt in all_types if vt.code.upper() != "SITE"}
        else:
            visible_type_ids = {vt.id for vt in all_types}

        child_ids = [
            tr.child_type_id
            for tr in t.allowed_child_transitions
            if tr.child_type_id in visible_type_ids
        ]

        if not multi_site:
            effective_is_root = (t.code.upper() == "PLANT")
        else:
            effective_is_root = (t.code.upper() == "SITE")

        return LocationTypeOut(
            id=t.id,
            code=t.code,
            name=t.name,
            description=t.description,
            is_root_type=effective_is_root,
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
        """Fetch all operational types and permitted parent-child transitions.

        When multi-site is disabled, returns only the operational types and transitions
        among them. Dormant transitions involving SITE remain safely preserved in DB.
        """
        types_out = await self.list_types(include_inactive=True)
        active_type_ids = {t.id for t in types_out}
        transitions = await self.repo.get_transitions()
        pair_outs = [
            TransitionPair(
                parent_type_id=tr.parent_type_id,
                child_type_id=tr.child_type_id,
            )
            for tr in transitions
            if tr.parent_type_id in active_type_ids and tr.child_type_id in active_type_ids
        ]
        return TransitionMatrixOut(transitions=pair_outs, types=types_out)

    async def update_transition_matrix(
        self,
        payload: TransitionMatrixUpdateRequest,
        actor: User,
    ) -> TransitionMatrixOut:
        """Update transition matrix with dormant Site preservation and in-use hierarchy safety."""
        # 0. Acquire exclusive hierarchy advisory lock to serialize against location mutations
        await acquire_hierarchy_exclusive_lock(self.session)

        multi_site = await is_multi_site_enabled(self.session)
        all_types = await self.repo.get_all(include_inactive=True)
        type_map = {t.id: t for t in all_types}

        if not multi_site:
            dormant_type_ids = {t.id for t in all_types if t.code.upper() == "SITE"}
            active_type_ids = {t.id for t in all_types if t.code.upper() != "SITE"}
        else:
            dormant_type_ids = set()
            active_type_ids = {t.id for t in all_types}

        submitted_pairs: set[tuple[UUID, UUID]] = set()
        for p in payload.transitions:
            if p.parent_type_id not in active_type_ids:
                p_obj = type_map.get(p.parent_type_id)
                p_code = p_obj.code if p_obj else str(p.parent_type_id)
                raise ValidationError(
                    f"Invalid transition: parent type '{p_code}' "
                    "is not permitted for transition editing."
                )
            if p.child_type_id not in active_type_ids:
                c_obj = type_map.get(p.child_type_id)
                c_code = c_obj.code if c_obj else str(p.child_type_id)
                raise ValidationError(
                    f"Invalid transition: child type '{c_code}' "
                    "is not permitted for transition editing."
                )
            submitted_pairs.add((p.parent_type_id, p.child_type_id))

        # Retrieve existing DB transitions to preserve dormant ones (e.g. SITE transitions)
        current_transitions = await self.repo.get_transitions()
        dormant_pairs = {
            (tr.parent_type_id, tr.child_type_id)
            for tr in current_transitions
            if tr.parent_type_id in dormant_type_ids or tr.child_type_id in dormant_type_ids
        }

        # Merge active submitted pairs with preserved dormant pairs
        effective_pairs = submitted_pairs | dormant_pairs

        # Existing hierarchy protection:
        # Check whether any existing locations currently use a relationship being removed
        in_use_pairs = await self.repo.get_transitions_in_use()
        for p_id, c_id in in_use_pairs:
            if (p_id, c_id) not in effective_pairs:
                p_type = type_map.get(p_id)
                c_type = type_map.get(c_id)
                p_code = p_type.code if p_type is not None else str(p_id)
                c_code = c_type.code if c_type is not None else str(c_id)
                raise ConflictError(
                    f"Cannot remove transition from '{p_code}' to '{c_code}' "
                    "because existing locations currently use this relationship."
                )

        # Update transitions atomically
        pair_list = sorted(effective_pairs)
        await self.repo.set_transitions(pair_list)

        # Audit trail
        await self.repo.record_audit_log(
            event_code="LOCATION_TRANSITIONS_UPDATED",
            actor_user_id=actor.id,
            metadata={
                "transition_count": len(pair_list),
                "active_count": len(submitted_pairs),
                "preserved_dormant_count": len(dormant_pairs),
            },
        )

        return await self.get_transition_matrix()

