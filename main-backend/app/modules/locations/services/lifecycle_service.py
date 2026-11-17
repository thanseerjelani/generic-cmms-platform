"""Lifecycle service orchestrating individual location state transitions and summaries."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError
from app.modules.identity.models import User
from app.modules.locations.exceptions import (
    ChildrenNotArchivedError,
    LocationBlockedByDependenciesError,
    LocationHasActiveChildrenError,
    ParentNotActiveError,
)
from app.modules.locations.models import Location
from app.modules.locations.protocols.dependency_checker import (
    LocationDependencyRegistry,
)
from app.modules.locations.repositories.location_repository import LocationRepository
from app.modules.locations.schemas.lifecycle import (
    LocationArchiveRequest,
    LocationDeactivateRequest,
    LocationReactivateRequest,
    LocationSummaryReportOut,
)
from app.modules.locations.schemas.location import LocationDetailOut
from app.modules.locations.services.location_service import LocationService


class LocationLifecycleService:
    """Service handling state transitions: ACTIVE <-> INACTIVE -> ARCHIVED and summaries."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = LocationRepository(session)
        self.location_service = LocationService(session)

    async def deactivate_location(
        self,
        location_id: UUID,
        payload: LocationDeactivateRequest,
        actor: User,
    ) -> LocationDetailOut:
        """Transition an ACTIVE location to INACTIVE."""
        # 1. Lock location row to serialize concurrent mutations
        location = await self.repo.get_by_id_for_update(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        # 2. State machine verification
        if location.status != "ACTIVE":
            raise ConflictError(
                f"Cannot deactivate location '{location.location_code}': "
                f"current status is '{location.status}', expected 'ACTIVE'."
            )

        # 3. Optimistic concurrency check
        if payload.version != location.version:
            raise ConflictError(
                f"Optimistic concurrency conflict: supplied version {payload.version} "
                f"does not match current version {location.version}."
            )

        # 4. Active-children blocker check
        children = await self.repo.get_direct_children_by_parent(location_id, for_share=False)
        active_children = [c for c in children if c.status == "ACTIVE"]
        if active_children:
            raise LocationHasActiveChildrenError(
                message="Cannot deactivate location: it has active child locations.",
                detail={
                    "blocking_children": [
                        {
                            "id": str(c.id),
                            "location_code": c.location_code,
                            "name": c.name,
                            "status": c.status,
                        }
                        for c in active_children
                    ]
                },
            )

        # 5. External dependency check (e.g. Work Orders, Assets, PM Schedules)
        try:
            blockers = await LocationDependencyRegistry.check_deactivation_blockers(
                location_id, self.session
            )
        except Exception as e:
            raise LocationBlockedByDependenciesError(
                message=f"Cannot deactivate location: dependency check failed closed ({e}).",
                detail={"error": str(e)},
            ) from e
        if blockers:
            raise LocationBlockedByDependenciesError(
                message="Cannot deactivate location: external dependencies are active.",
                detail={"blockers": [b.__dict__ for b in blockers]},
            )

        # 6. Apply state transition
        old_version = location.version
        location.status = "INACTIVE"
        location.version += 1
        location.updated_at = datetime.now(timezone.utc)
        location.updated_by_user_id = actor.id

        # 7. Audit trail
        audit_meta = {
            "previous_status": "ACTIVE",
            "new_status": "INACTIVE",
            "previous_version": old_version,
            "new_version": location.version,
        }
        if payload.reason:
            audit_meta["reason"] = payload.reason

        await self.repo.record_audit_log(
            event_code="LOCATION_DEACTIVATED",
            actor_user_id=actor.id,
            target_id=location.id,
            metadata=audit_meta,
        )

        await self.session.flush()
        return await self.location_service.get_location_detail(location.id)

    async def reactivate_location(
        self,
        location_id: UUID,
        payload: LocationReactivateRequest,
        actor: User,
    ) -> LocationDetailOut:
        """Transition an INACTIVE location back to ACTIVE."""
        # 1. Determine parent to enforce consistent multi-row lock ordering
        parent_id = await self.repo.get_parent_location_id(location_id)

        # 2. Acquire locks in deterministic sorted UUID order to prevent deadlocks
        ids_to_lock = [location_id]
        if parent_id is not None:
            ids_to_lock.append(parent_id)
        sorted_ids = sorted(set(ids_to_lock))

        locked_map: dict[UUID, Location] = {}
        for lid in sorted_ids:
            row = await self.repo.get_by_id_for_update(lid)
            if row is None:
                raise NotFoundError(f"Location '{lid}' not found.")
            locked_map[lid] = row

        location = locked_map[location_id]

        # In the unlikely event parent changed during lock acquisition, lock actual parent
        if (
            location.parent_location_id is not None
            and location.parent_location_id not in locked_map
        ):
            actual_parent = await self.repo.get_by_id_for_update(location.parent_location_id)
            if actual_parent is None:
                raise ConflictError("Parent location not found.")
            locked_map[location.parent_location_id] = actual_parent

        # 3. State machine verification under lock
        if location.status == "ARCHIVED":
            raise ConflictError(
                f"Cannot reactivate location '{location.location_code}': "
                "archived locations cannot be reactivated."
            )
        if location.status != "INACTIVE":
            raise ConflictError(
                f"Cannot reactivate location '{location.location_code}': "
                f"current status is '{location.status}', expected 'INACTIVE'."
            )

        # 4. Optimistic concurrency check
        if payload.version != location.version:
            raise ConflictError(
                f"Optimistic concurrency conflict: supplied version {payload.version} "
                f"does not match current version {location.version}."
            )

        # 5. Parent status check under lock (must be ACTIVE)
        if location.parent_location_id is not None:
            parent = locked_map[location.parent_location_id]
            if parent.status != "ACTIVE":
                raise ParentNotActiveError(
                    message="Cannot reactivate location: parent location is not ACTIVE.",
                    detail={
                        "parent_id": str(parent.id),
                        "parent_code": parent.location_code,
                        "parent_status": parent.status,
                    },
                )

        # 5. Apply state transition
        old_version = location.version
        location.status = "ACTIVE"
        location.version += 1
        location.updated_at = datetime.now(timezone.utc)
        location.updated_by_user_id = actor.id

        # 6. Audit trail
        await self.repo.record_audit_log(
            event_code="LOCATION_REACTIVATED",
            actor_user_id=actor.id,
            target_id=location.id,
            metadata={
                "previous_status": "INACTIVE",
                "new_status": "ACTIVE",
                "previous_version": old_version,
                "new_version": location.version,
            },
        )

        await self.session.flush()
        return await self.location_service.get_location_detail(location.id)

    async def archive_location(
        self,
        location_id: UUID,
        payload: LocationArchiveRequest,
        actor: User,
    ) -> LocationDetailOut:
        """Transition an INACTIVE location to ARCHIVED permanently."""
        # 1. Lock location row to serialize concurrent mutations
        location = await self.repo.get_by_id_for_update(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        # 2. State machine verification
        if location.status == "ACTIVE":
            raise ConflictError(
                f"Cannot archive location '{location.location_code}': "
                "location must be INACTIVE before archiving."
            )
        if location.status == "ARCHIVED":
            raise ConflictError(
                f"Location '{location.location_code}' is already ARCHIVED."
            )
        if location.status != "INACTIVE":
            raise ConflictError(
                f"Cannot archive location '{location.location_code}': "
                f"current status is '{location.status}', expected 'INACTIVE'."
            )

        # 3. Optimistic concurrency check
        if payload.version != location.version:
            raise ConflictError(
                f"Optimistic concurrency conflict: supplied version {payload.version} "
                f"does not match current version {location.version}."
            )

        # 4. Verify all direct children are ARCHIVED
        children = await self.repo.get_direct_children_by_parent(location_id, for_share=False)
        non_archived = [c for c in children if c.status != "ARCHIVED"]
        if non_archived:
            raise ChildrenNotArchivedError(
                message="Cannot archive location: all direct children must be ARCHIVED first.",
                detail={
                    "blocking_children": [
                        {
                            "id": str(c.id),
                            "location_code": c.location_code,
                            "name": c.name,
                            "status": c.status,
                        }
                        for c in non_archived
                    ]
                },
            )

        # 5. External dependency check for archiving
        try:
            blockers = await LocationDependencyRegistry.check_archive_blockers(
                location_id, self.session
            )
        except Exception as e:
            raise LocationBlockedByDependenciesError(
                message=f"Cannot archive location: dependency check failed closed ({e}).",
                detail={"error": str(e)},
            ) from e
        if blockers:
            raise LocationBlockedByDependenciesError(
                message="Cannot archive location: external dependencies are active.",
                detail={"blockers": [b.__dict__ for b in blockers]},
            )

        # 6. Apply state transition
        now = datetime.now(timezone.utc)
        old_version = location.version
        location.status = "ARCHIVED"
        location.archived_at = now
        location.version += 1
        location.updated_at = now
        location.updated_by_user_id = actor.id

        # 7. Audit trail
        audit_meta = {
            "previous_status": "INACTIVE",
            "new_status": "ARCHIVED",
            "previous_version": old_version,
            "new_version": location.version,
            "archived_at": now.isoformat(),
        }
        if payload.reason:
            audit_meta["reason"] = payload.reason

        await self.repo.record_audit_log(
            event_code="LOCATION_ARCHIVED",
            actor_user_id=actor.id,
            target_id=location.id,
            metadata=audit_meta,
        )

        await self.session.flush()
        return await self.location_service.get_location_detail(location.id)

    async def get_location_summary(self, location_id: UUID) -> LocationSummaryReportOut:
        """Fetch comprehensive summary metrics for a location."""
        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        # Child status counts
        child_counts = await self.repo.get_children_status_counts(location_id)
        active_cnt = child_counts.get("ACTIVE", 0)
        inactive_cnt = child_counts.get("INACTIVE", 0)
        archived_cnt = child_counts.get("ARCHIVED", 0)
        direct_total = active_cnt + inactive_cnt + archived_cnt

        # Recursive descendants count
        recursive_cnt = await self.repo.get_recursive_descendants_count(location_id)

        # Team counts
        primary_teams, supporting_teams = await self.repo.get_team_assignment_counts(location_id)

        # Attachments count (without loading BYTEA blobs)
        attachments_cnt = await self.repo.get_attachment_count(location_id)

        # Site and Timezone resolution via ancestors chain
        ancestors = await self.repo.get_ancestors_chain(location.id)
        resolved_site_id = None
        resolved_site_code = None
        resolved_site_name = None

        for a in reversed(ancestors):
            if a["is_site_level"]:
                resolved_site_id = a["id"]
                resolved_site_code = a["location_code"]
                resolved_site_name = a["name"]
                break

        if not resolved_site_id and ancestors:
            root = ancestors[0]
            resolved_site_id = root["id"]
            resolved_site_code = root["location_code"]
            resolved_site_name = root["name"]

        effective_tz = location.timezone
        if not effective_tz:
            for a in reversed(ancestors):
                if a["timezone"]:
                    effective_tz = a["timezone"]
                    break
        if not effective_tz:
            effective_tz = await self.location_service._resolve_system_timezone()

        return LocationSummaryReportOut(
            id=location.id,
            location_code=location.location_code,
            name=location.name,
            location_type_id=location.location_type_id,
            type_code=location.location_type.code,
            type_name=location.location_type.name,
            status=location.status,
            direct_children_count=direct_total,
            active_children_count=active_cnt,
            inactive_children_count=inactive_cnt,
            archived_children_count=archived_cnt,
            recursive_descendants_count=recursive_cnt,
            primary_teams_count=primary_teams,
            supporting_teams_count=supporting_teams,
            attachments_count=attachments_cnt,
            resolved_site_id=resolved_site_id,
            resolved_site_code=resolved_site_code,
            resolved_site_name=resolved_site_name,
            timezone=effective_tz,
            version=location.version,
            created_at=location.created_at,
            updated_at=location.updated_at,
            archived_at=location.archived_at,
        )

