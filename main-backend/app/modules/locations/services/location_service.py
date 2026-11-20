"""Location Service orchestrating CRUD, recursive hierarchy, teams, and documents."""

from __future__ import annotations

from collections.abc import Collection
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.modules.attachments.services.file_service import FileManagementService
from app.modules.identity.models import OrganizationSetting, User
from app.modules.locations.models.location import Location, LocationAttachment
from app.modules.locations.repositories.location_repository import LocationRepository
from app.modules.locations.repositories.location_type_repository import LocationTypeRepository
from app.modules.locations.schemas.location import (
    BreadcrumbItem,
    LocationAttachmentOut,
    LocationCreateRequest,
    LocationDetailOut,
    LocationListResponse,
    LocationMoveRequest,
    LocationSummaryOut,
    LocationTeamAssignmentOut,
    LocationTeamAssignRequest,
    LocationTreeNode,
    LocationUpdateRequest,
)
from app.modules.locations.services.configuration import (
    acquire_hierarchy_shared_lock,
    is_multi_site_enabled,
)


class LocationService:
    """Service handling all Location domain rules and transactions."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = LocationRepository(session)
        self.type_repo = LocationTypeRepository(session)
        self.file_service = FileManagementService(session)

    # ── Helpers & Settings ─────────────────────────────────────────────────────

    async def _get_location_settings(self) -> tuple[str, str]:
        """Fetch location code mode and prefix from OrganizationSettings."""
        stmt = select(OrganizationSetting.settings_json).limit(1)
        res = await self.session.execute(stmt)
        settings = res.scalar_one_or_none() or {}
        code_mode = settings.get("location.code_mode", "AUTO").upper()
        code_prefix = settings.get("location.code_prefix", "LOC-")
        return code_mode, code_prefix

    async def _resolve_system_timezone(self) -> str:
        """Fetch system default timezone from OrganizationSettings or fallback."""
        stmt = select(OrganizationSetting.settings_json).limit(1)
        res = await self.session.execute(stmt)
        settings = res.scalar_one_or_none() or {}
        return (
            settings.get("location.default_timezone")
            or settings.get("system.default_timezone")
            or "Asia/Kolkata"
        )

    # ── Location CRUD ──────────────────────────────────────────────────────────

    async def create_location(
        self,
        payload: LocationCreateRequest,
        actor: User,
        effective_permissions: Collection[str] | None = None,
    ) -> LocationDetailOut:
        """Create a new root or child location with full validation."""
        # 0. User location scope validation
        await self.validate_can_create_location(actor.id, payload.parent_location_id)

        # 0.1 Transaction-scoped shared hierarchy lock
        await acquire_hierarchy_shared_lock(self.session)

        # 1. Location Type validation
        loc_type = await self.type_repo.get_by_id(payload.location_type_id)
        if loc_type is None or not loc_type.is_active:
            raise ValidationError(
                f"Location type '{payload.location_type_id}' does not exist or is inactive."
            )

        multi_site = await is_multi_site_enabled(self.session)
        if not multi_site and loc_type.code.upper() == "SITE":
            raise ValidationError("Location type 'SITE' is not enabled for this installation.")

        # 2. Parent-child transition & root validation
        if payload.parent_location_id is None:
            if not multi_site:
                if loc_type.code.upper() != "PLANT":
                    raise ValidationError(
                        f"Location type '{loc_type.code}' is not permitted as a root location."
                    )
            else:
                if loc_type.code.upper() != "SITE":
                    raise ValidationError(
                        f"Location type '{loc_type.code}' is not permitted as a root location."
                    )
        else:
            parent = await self.repo.get_by_id_for_update(payload.parent_location_id)
            if parent is None:
                raise NotFoundError(f"Parent location '{payload.parent_location_id}' not found.")
            if parent.status != "ACTIVE":
                raise ConflictError(
                    f"Cannot create child under parent with status '{parent.status}'. "
                    "Parent must be ACTIVE."
                )
            parent_type = await self.type_repo.get_by_id(parent.location_type_id)
            if not multi_site and parent_type and parent_type.code.upper() == "SITE":
                raise ValidationError("Location type 'SITE' is not enabled for this installation.")

            allowed = await self.repo.is_transition_allowed(parent.location_type_id, loc_type.id)
            if not allowed:
                parent_code = parent_type.code if parent_type else "UNKNOWN"
                raise ValidationError(
                    f"Hierarchy transition from '{parent_code}' to '{loc_type.code}' "
                    "is not permitted."
                )

        # 3. Location code resolution
        code_mode, code_prefix = await self._get_location_settings()
        effective_perms = effective_permissions if effective_permissions is not None else []
        if payload.location_code and payload.location_code.strip():
            if code_mode == "AUTO":
                if "locations.change_code" not in effective_perms:
                    raise ValidationError(
                        "Manual location code override in AUTO mode is not permitted "
                        "without 'locations.change_code' permission."
                    )
            code = payload.location_code.strip().upper()
        else:
            if code_mode == "MANUAL":
                raise ValidationError(
                    "Location code is required when code generation mode is MANUAL."
                )
            code = await self.repo.get_next_sequence_code(prefix=code_prefix)

        # 4. Uniqueness checks
        existing_code = await self.repo.get_by_code(code)
        if existing_code is not None:
            raise ConflictError(f"Location with code '{code}' already exists.")

        if payload.barcode_value and payload.barcode_value.strip():
            existing_bc = await self.repo.get_by_barcode(payload.barcode_value.strip())
            if existing_bc is not None:
                raise ConflictError(f"Barcode value '{payload.barcode_value}' is already in use.")

        # 5. Department validation
        if payload.department_id is not None:
            is_active_dept = await self.repo.is_active_department(payload.department_id)
            if not is_active_dept:
                raise ValidationError(
                    f"Department '{payload.department_id}' does not exist or is not ACTIVE."
                )

        # 6. Persist Location
        location = Location(
            location_code=code,
            name=payload.name,
            location_type_id=loc_type.id,
            parent_location_id=payload.parent_location_id,
            status="ACTIVE",
            description=payload.description,
            address=payload.address,
            timezone=payload.timezone,
            department_id=payload.department_id,
            barcode_value=payload.barcode_value.strip() if payload.barcode_value else None,
            sort_order=payload.sort_order,
            version=1,
            created_by_user_id=actor.id,
            updated_by_user_id=actor.id,
        )
        created = await self.repo.create_location(location)

        # 7. Audit Log
        parent_id_str = str(created.parent_location_id) if created.parent_location_id else None
        await self.repo.record_audit_log(
            event_code="LOCATION_CREATED",
            actor_user_id=actor.id,
            target_id=created.id,
            metadata={
                "location_code": created.location_code,
                "name": created.name,
                "location_type_code": loc_type.code,
                "parent_location_id": parent_id_str,
            },
        )

        return await self.get_location_detail(created.id)

    async def update_location(
        self,
        location_id: UUID,
        payload: LocationUpdateRequest,
        actor: User,
        effective_permissions: Collection[str] | None = None,
    ) -> LocationDetailOut:
        """Update mutable metadata of a location with optimistic concurrency protection."""
        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        effective_perms = effective_permissions if effective_permissions is not None else set()

        # Optimistic concurrency check
        if payload.version != location.version:
            raise ConflictError(
                f"Optimistic concurrency conflict: supplied version {payload.version} "
                f"does not match current version {location.version}."
            )

        before_state = {
            "name": location.name,
            "location_code": location.location_code,
            "description": location.description,
            "address": location.address,
            "timezone": location.timezone,
            "department_id": str(location.department_id) if location.department_id else None,
            "barcode_value": location.barcode_value,
            "sort_order": location.sort_order,
        }

        # Code change requires explicit permission
        if payload.location_code is not None:
            normalized_code = payload.location_code.strip().upper()
            if normalized_code != location.location_code:
                if "locations.change_code" not in effective_perms:
                    raise ValidationError(
                        "Permission 'locations.change_code' is required to modify a location code."
                    )
                existing = await self.repo.get_by_code(normalized_code)
                if existing is not None and existing.id != location.id:
                    raise ConflictError(f"Location with code '{normalized_code}' already exists.")
                location.location_code = normalized_code

        if payload.name is not None:
            location.name = payload.name.strip()
        if payload.description is not None:
            location.description = payload.description
        if payload.address is not None:
            location.address = payload.address
        if payload.timezone is not None:
            location.timezone = payload.timezone
        if payload.sort_order is not None:
            location.sort_order = payload.sort_order

        # Department validation
        if payload.department_id is not None:
            if payload.department_id != location.department_id:
                is_active = await self.repo.is_active_department(payload.department_id)
                if not is_active:
                    raise ValidationError(
                        f"Department '{payload.department_id}' does not exist or is not ACTIVE."
                    )
                location.department_id = payload.department_id

        # Barcode validation
        if payload.barcode_value is not None:
            clean_bc = payload.barcode_value.strip() or None
            if clean_bc != location.barcode_value and clean_bc is not None:
                existing_bc = await self.repo.get_by_barcode(clean_bc)
                if existing_bc is not None and existing_bc.id != location.id:
                    raise ConflictError(f"Barcode value '{clean_bc}' is already in use.")
            location.barcode_value = clean_bc

        location.version += 1
        location.updated_by_user_id = actor.id

        # Audit Trail
        await self.repo.record_audit_log(
            event_code="LOCATION_UPDATED",
            actor_user_id=actor.id,
            target_id=location.id,
            metadata={
                "before": before_state,
                "after": {
                    "name": location.name,
                    "location_code": location.location_code,
                    "description": location.description,
                    "address": location.address,
                    "timezone": location.timezone,
                    "department_id": (
                        str(location.department_id) if location.department_id else None
                    ),
                    "barcode_value": location.barcode_value,
                    "sort_order": location.sort_order,
                },
                "version": location.version,
            },
        )

        return await self.get_location_detail(location.id)

    async def move_location(
        self,
        location_id: UUID,
        payload: LocationMoveRequest,
        actor: User,
    ) -> LocationDetailOut:
        """Reparent a location or move it to root with cycle and transition checks."""
        # 0. User location scope validation
        await self.validate_can_move_location(
            actor.id, location_id, payload.new_parent_location_id
        )

        # 0.1 Transaction-scoped shared hierarchy lock
        await acquire_hierarchy_shared_lock(self.session)

        # Direct self parent check
        if payload.new_parent_location_id == location_id:
            raise ValidationError("A location cannot be its own parent.")

        # Determine locks to acquire:
        # sort UUIDs to enforce deterministic lock order and prevent deadlocks
        ids_to_lock = [location_id]
        if payload.new_parent_location_id is not None:
            ids_to_lock.append(payload.new_parent_location_id)
        sorted_ids = sorted(set(ids_to_lock))

        locked_map = {}
        for lid in sorted_ids:
            row = await self.repo.get_by_id_for_update(lid)
            if row is None:
                raise NotFoundError(f"Location '{lid}' not found.")
            locked_map[lid] = row

        location = locked_map[location_id]

        if location.status == "ARCHIVED":
            raise ConflictError("Cannot move an ARCHIVED location.")

        # Optimistic concurrency check
        if payload.version != location.version:
            raise ConflictError(
                f"Optimistic concurrency conflict: supplied version {payload.version} "
                f"does not match current version {location.version}."
            )

        # No-op check
        if payload.new_parent_location_id == location.parent_location_id:
            return await self.get_location_detail(location.id)

        loc_type = await self.type_repo.get_by_id(location.location_type_id)
        if loc_type is None:
            raise ValidationError("Invalid location type.")

        multi_site = await is_multi_site_enabled(self.session)
        if not multi_site and loc_type.code.upper() == "SITE":
            raise ValidationError("Location type 'SITE' is not enabled for this installation.")

        if payload.new_parent_location_id is None:
            # Moving to root: verify type is allowed as root
            if not multi_site:
                if loc_type.code.upper() != "PLANT":
                    raise ValidationError(
                        f"Location type '{loc_type.code}' cannot be moved to root "
                        "(not an allowed root type)."
                    )
            else:
                if loc_type.code.upper() != "SITE":
                    raise ValidationError(
                        f"Location type '{loc_type.code}' cannot be moved to root "
                        "(not an allowed root type)."
                    )
        else:
            # Moving under target parent: verify target exists and is active
            target_parent = locked_map[payload.new_parent_location_id]
            if target_parent.status != "ACTIVE":
                raise ConflictError(
                    f"Target parent is not active (status is '{target_parent.status}')."
                )

            target_parent_type = await self.type_repo.get_by_id(target_parent.location_type_id)
            if not multi_site and target_parent_type and target_parent_type.code.upper() == "SITE":
                raise ValidationError("Location type 'SITE' is not enabled for this installation.")

            # Cycle detection: target parent must not be a descendant of this location
            is_desc = await self.repo.is_descendant(
                potential_descendant_id=payload.new_parent_location_id,
                ancestor_id=location.id,
            )
            if is_desc:
                raise ValidationError(
                    "Circular hierarchy detected: cannot move a location under "
                    "one of its own descendants."
                )

            # Transition validation
            allowed = await self.repo.is_transition_allowed(
                target_parent.location_type_id, location.location_type_id
            )
            if not allowed:
                target_type = await self.type_repo.get_by_id(target_parent.location_type_id)
                target_code = target_type.code if target_type else "UNKNOWN"
                raise ValidationError(
                    f"Hierarchy transition from '{target_code}' to '{loc_type.code}' "
                    "is not permitted."
                )

        old_parent_id = location.parent_location_id
        location.parent_location_id = payload.new_parent_location_id
        location.version += 1
        location.updated_by_user_id = actor.id

        after_parent_str = (
            str(payload.new_parent_location_id) if payload.new_parent_location_id else None
        )
        await self.repo.record_audit_log(
            event_code="LOCATION_MOVED",
            actor_user_id=actor.id,
            target_id=location.id,
            metadata={
                "before_parent_location_id": str(old_parent_id) if old_parent_id else None,
                "after_parent_location_id": after_parent_str,
                "version": location.version,
            },
        )

        return await self.get_location_detail(location.id)

    # ── Detail & Calculations ──────────────────────────────────────────────────

    async def get_location_detail(
        self, location_id: UUID, user_id: UUID | None = None
    ) -> LocationDetailOut:
        """Fetch location detail with resolved site, timezone, breadcrumbs, teams, and documents."""
        if user_id is not None:
            from app.modules.locations.dependencies import assert_location_in_scope

            await assert_location_in_scope(location_id, user_id, self.session)

        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        is_restricted = False
        effective_roots: set[UUID] = set()
        if user_id is not None:
            is_global = await self.repo.is_user_globally_scoped(user_id)
            if not is_global:
                is_restricted = True
                effective_roots = set(await self.repo.get_user_effective_scope_root_ids(user_id))

        if is_restricted:
            assert user_id is not None
            breadcrumbs = await self.get_bounded_breadcrumbs(location.id, user_id)
        else:
            # Ancestors CTE for breadcrumbs
            ancestors = await self.repo.get_ancestors_chain(location.id)
            breadcrumbs = [
                BreadcrumbItem(
                    id=a["id"],
                    location_code=a["location_code"],
                    name=a["name"],
                    type_code=a["type_code"],
                )
                for a in ancestors
            ]

        # Site resolution: nearest ancestor-or-self with is_site_level=True, fallback to root
        ancestors_for_site = await self.repo.get_ancestors_chain(location.id)
        resolved_site_id = None
        resolved_site_code = None
        resolved_site_name = None

        # Check from self up to root
        for a in reversed(ancestors_for_site):
            if a["is_site_level"]:
                resolved_site_id = a["id"]
                resolved_site_code = a["location_code"]
                resolved_site_name = a["name"]
                break

        # Fallback to root if none had is_site_level=True
        if resolved_site_id is None and ancestors_for_site:
            root_a = ancestors_for_site[0]
            resolved_site_id = root_a["id"]
            resolved_site_code = root_a["location_code"]
            resolved_site_name = root_a["name"]

        # Timezone resolution: nearest ancestor-or-self with configured timezone,
        # fallback to org default
        resolved_tz = None
        for a in reversed(ancestors_for_site):
            if a["timezone"] and a["timezone"].strip():
                resolved_tz = a["timezone"].strip()
                break

        if resolved_tz is None:
            resolved_tz = await self._resolve_system_timezone()

        # Mask parent_location_id if location is an effective scope root for restricted user
        parent_loc_id = location.parent_location_id
        if is_restricted and location.id in effective_roots:
            parent_loc_id = None

        # Team assignments
        team_assignments = await self.repo.get_team_assignments_for_location(location.id)
        teams_out = [
            LocationTeamAssignmentOut(
                team_id=t.team_id,
                team_code=t.team.team_code,
                team_name=t.team.name,
                responsibility_type=t.responsibility_type,
            )
            for t in team_assignments
        ]

        # Attachments
        attachments = await self.repo.get_attachments_for_location(location.id)
        att_out = [
            LocationAttachmentOut(
                id=att.id,
                location_id=att.location_id,
                file_object_id=att.file_object_id,
                file_name=att.file_object.file_name,
                content_type=att.file_object.content_type,
                file_size_bytes=att.file_object.file_size_bytes,
                checksum_sha256=att.file_object.checksum_sha256,
                category=att.category,
                caption=att.caption,
                sort_order=att.sort_order,
                created_at=att.created_at,
            )
            for att in attachments
        ]

        return LocationDetailOut(
            id=location.id,
            location_code=location.location_code,
            name=location.name,
            location_type_id=location.location_type_id,
            type_code=location.location_type.code,
            type_name=location.location_type.name,
            parent_location_id=parent_loc_id,
            status=location.status,
            description=location.description,
            address=location.address,
            timezone=location.timezone,
            department_id=location.department_id,
            department_name=location.department.name if location.department else None,
            barcode_value=location.barcode_value,
            sort_order=location.sort_order,
            version=location.version,
            created_at=location.created_at,
            updated_at=location.updated_at,
            archived_at=location.archived_at,
            created_by_user_id=location.created_by_user_id,
            updated_by_user_id=location.updated_by_user_id,
            breadcrumbs=breadcrumbs,
            resolved_site_id=resolved_site_id,
            resolved_site_code=resolved_site_code,
            resolved_site_name=resolved_site_name,
            resolved_timezone=resolved_tz,
            teams=teams_out,
            attachments=att_out,
        )

    # ── Hierarchy Queries ──────────────────────────────────────────────────────

    async def list_locations(
        self,
        parent_id: UUID | None = None,
        is_root: bool = False,
        status: str | None = None,
        type_code: str | None = None,
        search: str | None = None,
        page: int = 1,
        page_size: int = 50,
        user_id: UUID | None = None,
    ) -> LocationListResponse:
        """List locations with pagination, search, and filtering."""
        items, total = await self.repo.list_locations(
            parent_id=parent_id,
            is_root=is_root,
            status=status,
            type_code=type_code,
            search=search,
            page=page,
            page_size=page_size,
            user_id=user_id,
        )

        is_restricted = False
        effective_roots: set[UUID] = set()
        if user_id is not None:
            is_global = await self.repo.is_user_globally_scoped(user_id)
            if not is_global:
                is_restricted = True
                effective_roots = set(await self.repo.get_user_effective_scope_root_ids(user_id))

        summaries: list[LocationSummaryOut] = []
        for loc in items:
            has_child = await self.repo.has_children(loc.id)
            parent_loc_id = loc.parent_location_id
            if is_restricted and loc.id in effective_roots:
                parent_loc_id = None

            summaries.append(
                LocationSummaryOut(
                    id=loc.id,
                    location_code=loc.location_code,
                    name=loc.name,
                    location_type_id=loc.location_type_id,
                    type_code=loc.location_type.code,
                    type_name=loc.location_type.name,
                    parent_location_id=parent_loc_id,
                    status=loc.status,
                    timezone=loc.timezone,
                    sort_order=loc.sort_order,
                    version=loc.version,
                    has_children=has_child,
                    created_at=loc.created_at,
                    updated_at=loc.updated_at,
                )
            )

        total_pages = (total + page_size - 1) // page_size if total > 0 else 1
        return LocationListResponse(
            items=summaries,
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_children(
        self,
        location_id: UUID,
        status_filter: str | None = None,
        user_id: UUID | None = None,
    ) -> list[LocationSummaryOut]:
        """Fetch immediate child locations."""
        if user_id is not None:
            from app.modules.locations.dependencies import assert_location_in_scope

            await assert_location_in_scope(location_id, user_id, self.session)

        parent = await self.repo.get_by_id(location_id)
        if parent is None:
            raise NotFoundError("Location not found.")

        children = await self.repo.get_direct_children(location_id, status_filter=status_filter)
        summaries: list[LocationSummaryOut] = []
        for loc in children:
            has_child = await self.repo.has_children(loc.id)
            summaries.append(
                LocationSummaryOut(
                    id=loc.id,
                    location_code=loc.location_code,
                    name=loc.name,
                    location_type_id=loc.location_type_id,
                    type_code=loc.location_type.code,
                    type_name=loc.location_type.name,
                    parent_location_id=loc.parent_location_id,
                    status=loc.status,
                    timezone=loc.timezone,
                    sort_order=loc.sort_order,
                    version=loc.version,
                    has_children=has_child,
                    created_at=loc.created_at,
                    updated_at=loc.updated_at,
                )
            )
        return summaries

    async def get_descendants(
        self,
        location_id: UUID,
        max_depth: int = 10,
        user_id: UUID | None = None,
    ) -> list[LocationSummaryOut]:
        """Fetch all descendants of a location."""
        if user_id is not None:
            from app.modules.locations.dependencies import assert_location_in_scope

            await assert_location_in_scope(location_id, user_id, self.session)

        parent = await self.repo.get_by_id(location_id)
        if parent is None:
            raise NotFoundError("Location not found.")

        rows = await self.repo.get_descendant_records(location_id, max_depth=max_depth)
        summaries: list[LocationSummaryOut] = []
        for r in rows:
            has_child = await self.repo.has_children(r["id"])
            summaries.append(
                LocationSummaryOut(
                    id=r["id"],
                    location_code=r["location_code"],
                    name=r["name"],
                    location_type_id=r["location_type_id"],
                    type_code=r["type_code"],
                    type_name=r["type_name"],
                    parent_location_id=r["parent_location_id"],
                    status=r["status"],
                    timezone=r["timezone"],
                    sort_order=r["sort_order"],
                    version=r["version"],
                    has_children=has_child,
                    created_at=r["created_at"],
                    updated_at=r["updated_at"],
                )
            )
        return summaries

    async def get_tree(
        self,
        root_id: UUID | None = None,
        max_depth: int = 5,
        user_id: UUID | None = None,
    ) -> list[LocationTreeNode]:
        """Fetch recursive tree hierarchy starting from root locations (or a specific root)."""
        is_restricted = False
        if user_id is not None:
            is_global = await self.repo.is_user_globally_scoped(user_id)
            if not is_global:
                is_restricted = True

        if root_id is not None:
            if is_restricted:
                assert user_id is not None
                from app.modules.locations.dependencies import assert_location_in_scope

                await assert_location_in_scope(root_id, user_id, self.session)
            root_loc = await self.repo.get_by_id(root_id)
            if root_loc is None:
                raise NotFoundError("Location not found.")
            roots = [root_loc]
        else:
            if is_restricted:
                assert user_id is not None
                roots = await self.repo.get_visible_tree_roots(user_id)
            else:
                roots = await self.repo.get_direct_children(None)

        tree: list[LocationTreeNode] = []

        async def _build_node(loc: Location, current_depth: int) -> LocationTreeNode:
            has_child = await self.repo.has_children(loc.id)
            node = LocationTreeNode(
                id=loc.id,
                location_code=loc.location_code,
                name=loc.name,
                location_type_id=loc.location_type_id,
                type_code=loc.location_type.code,
                type_name=loc.location_type.name,
                status=loc.status,
                sort_order=loc.sort_order,
                has_children=has_child,
                children=[],
            )
            if has_child and current_depth < max_depth:
                children = await self.repo.get_direct_children(loc.id)
                for c in children:
                    child_node = await _build_node(c, current_depth + 1)
                    node.children.append(child_node)
            return node

        for r in roots:
            node = await _build_node(r, 1)
            tree.append(node)

        return tree

    # ── Team Assignments ───────────────────────────────────────────────────────

    async def assign_team(
        self,
        location_id: UUID,
        payload: LocationTeamAssignRequest,
        actor: User,
    ) -> LocationDetailOut:
        """Assign or update a team responsibility for a location."""
        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        # Check team exists and is active
        is_active = await self.repo.is_active_team(payload.team_id)
        if not is_active:
            raise ValidationError(f"Team '{payload.team_id}' does not exist or is not ACTIVE.")

        # If PRIMARY, verify no other team is assigned as PRIMARY
        if payload.responsibility_type == "PRIMARY":
            current_primary = await self.repo.get_primary_team_assignment(location_id)
            if current_primary is not None and current_primary.team_id != payload.team_id:
                raise ConflictError(
                    f"Location already has a PRIMARY team assigned (team_id "
                    f"'{current_primary.team_id}'). Remove the existing primary assignment first."
                )

        await self.repo.add_team_assignment(
            location_id=location_id,
            team_id=payload.team_id,
            responsibility_type=payload.responsibility_type,
        )

        await self.repo.record_audit_log(
            event_code="LOCATION_TEAM_ASSIGNED",
            actor_user_id=actor.id,
            target_id=location_id,
            metadata={
                "team_id": str(payload.team_id),
                "responsibility_type": payload.responsibility_type,
            },
        )

        return await self.get_location_detail(location_id)

    async def remove_team(
        self,
        location_id: UUID,
        team_id: UUID,
        actor: User,
    ) -> LocationDetailOut:
        """Remove a team assignment from a location."""
        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        removed = await self.repo.remove_team_assignment(location_id, team_id)
        if not removed:
            raise NotFoundError("Team assignment not found.")

        await self.repo.record_audit_log(
            event_code="LOCATION_TEAM_REMOVED",
            actor_user_id=actor.id,
            target_id=location_id,
            metadata={"team_id": str(team_id)},
        )

        return await self.get_location_detail(location_id)

    # ── Document Attachments ───────────────────────────────────────────────────

    async def attach_document(
        self,
        location_id: UUID,
        file_name: str,
        content_type: str,
        data: bytes,
        category: str = "DOCUMENT",
        caption: str | None = None,
        sort_order: int = 0,
        actor: User | None = None,
    ) -> LocationAttachmentOut:
        """Upload and associate a document with a location using centralized BYTEA storage."""
        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        actor_id = actor.id if actor else None

        # 1. Store via centralized file management service
        file_obj = await self.file_service.store_file(
            file_name=file_name,
            content_type=content_type,
            data=data,
            uploaded_by_user_id=actor_id,
        )

        # 2. Link attachment
        att = await self.repo.add_attachment(
            location_id=location_id,
            file_object_id=file_obj.id,
            category=category,
            caption=caption,
            sort_order=sort_order,
        )

        # 3. Location-level audit event
        await self.repo.record_audit_log(
            event_code="LOCATION_DOCUMENT_ATTACHED",
            actor_user_id=actor_id,
            target_id=location_id,
            metadata={
                "attachment_id": str(att.id),
                "file_object_id": str(file_obj.id),
                "file_name": file_obj.file_name,
                "category": att.category,
            },
        )

        return LocationAttachmentOut(
            id=att.id,
            location_id=att.location_id,
            file_object_id=att.file_object_id,
            file_name=file_obj.file_name,
            content_type=file_obj.content_type,
            file_size_bytes=file_obj.file_size_bytes,
            checksum_sha256=file_obj.checksum_sha256,
            category=att.category,
            caption=att.caption,
            sort_order=att.sort_order,
            created_at=att.created_at,
        )

    async def attach_existing_file(
        self,
        location_id: UUID,
        file_object_id: UUID,
        category: str = "DOCUMENT",
        caption: str | None = None,
        sort_order: int = 0,
        actor: User | None = None,
    ) -> LocationAttachment:
        """Attach existing file object to location, locking row to coordinate with deletions."""
        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        # Serialize reference creation against concurrent deletions
        locked_file = await self.file_service.lock_file(file_object_id)
        if locked_file is None:
            raise NotFoundError("File object not found.")

        att = await self.repo.add_attachment(
            location_id=location_id,
            file_object_id=file_object_id,
            category=category,
            caption=caption,
            sort_order=sort_order,
        )

        actor_id = actor.id if actor else None
        await self.repo.record_audit_log(
            event_code="LOCATION_DOCUMENT_ATTACHED",
            actor_user_id=actor_id,
            target_id=location_id,
            metadata={
                "attachment_id": str(att.id),
                "file_object_id": str(file_object_id),
                "file_name": locked_file.file_name,
                "category": att.category,
            },
        )
        return att

    async def get_document_content(
        self, location_id: UUID, attachment_id: UUID
    ) -> tuple[str, str, bytes]:
        """Fetch attachment file content, returning (file_name, content_type, binary_data)."""
        att = await self.repo.get_attachment(location_id, attachment_id)
        if att is None:
            raise NotFoundError("Attachment not found.")

        file_obj, data = await self.file_service.get_file_content(att.file_object_id)
        return file_obj.file_name, file_obj.content_type, data

    async def delete_document(
        self, location_id: UUID, attachment_id: UUID, actor: User
    ) -> None:
        """Delete a location attachment and purge file if unreferenced elsewhere."""
        location = await self.repo.get_by_id(location_id)
        if location is None:
            raise NotFoundError("Location not found.")

        att = await self.repo.get_attachment(location_id, attachment_id)
        if att is None:
            raise NotFoundError("Attachment not found.")

        file_id = att.file_object_id

        # 1. Acquire exclusive row lock on core.file_objects to serialize competing lifecycle ops
        locked_file = await self.file_service.lock_file(file_id)
        file_name = locked_file.file_name if locked_file else "unknown"

        # 2. Remove location attachment association
        await self.repo.remove_attachment(location_id, attachment_id)

        # 3. Record location-level audit event for document detachment
        await self.repo.record_audit_log(
            event_code="LOCATION_DOCUMENT_DETACHED",
            actor_user_id=actor.id,
            target_id=location_id,
            metadata={
                "attachment_id": str(attachment_id),
                "file_object_id": str(file_id),
                "file_name": file_name,
                "category": att.category,
            },
        )

        # 4. Check if file is referenced by any remaining location attachment
        is_referenced = await self.repo.is_file_referenced_elsewhere(
            file_object_id=file_id, excluding_attachment_id=attachment_id
        )
        if not is_referenced:
            # Purge the file and its BYTEA content safely (emits DOCUMENT_DELETED)
            await self.file_service.delete_file(file_id, actor_user_id=actor.id)

    # ── User Location Scope Helpers ────────────────────────────────────────────

    async def is_user_globally_scoped(self, user_id: UUID) -> bool:
        """Check if user has universal (GLOBAL) location access."""
        return await self.repo.is_user_globally_scoped(user_id)

    async def get_scoped_location_ids(self, user_id: UUID) -> set[UUID] | None:
        """Fetch deduplicated accessible location IDs (None if GLOBAL)."""
        return await self.repo.get_scoped_location_ids(user_id)

    async def is_location_in_user_scope(self, user_id: UUID, location_id: UUID) -> bool:
        """Check if location_id is within the user's data scope."""
        return await self.repo.is_location_in_user_scope(user_id, location_id)

    async def get_visible_tree_roots(self, user_id: UUID) -> list[LocationTreeNode]:
        """Fetch visible top-level tree root nodes for a user."""
        roots = await self.repo.get_visible_tree_roots(user_id)
        nodes: list[LocationTreeNode] = []
        for loc in roots:
            has_child = await self.repo.has_children(loc.id)
            nodes.append(
                LocationTreeNode(
                    id=loc.id,
                    location_code=loc.location_code,
                    name=loc.name,
                    location_type_id=loc.location_type_id,
                    type_code=loc.location_type.code,
                    type_name=loc.location_type.name,
                    status=loc.status,
                    sort_order=loc.sort_order,
                    has_children=has_child,
                    children=[],
                )
            )
        return nodes

    async def get_bounded_breadcrumbs(
        self, location_id: UUID, user_id: UUID
    ) -> list[BreadcrumbItem]:
        """Fetch breadcrumb chain bounded by the user's highest assigned scope boundary.

        Raises NotFoundError (404) if the target location is outside user scope or does not exist.
        """
        from app.modules.locations.dependencies import assert_location_in_scope

        await assert_location_in_scope(location_id, user_id, self.session)
        ancestors = await self.repo.get_bounded_ancestors_chain(location_id, user_id)
        return [
            BreadcrumbItem(
                id=a["id"],
                location_code=a["location_code"],
                name=a["name"],
                type_code=a["type_code"],
            )
            for a in ancestors
        ]

    async def validate_can_create_location(
        self, user_id: UUID, parent_location_id: UUID | None
    ) -> None:
        """Validate location creation constraints."""
        from app.modules.locations.dependencies import validate_can_create_location

        await validate_can_create_location(user_id, parent_location_id, self.session)

    async def validate_can_move_location(
        self, user_id: UUID, location_id: UUID, new_parent_id: UUID | None
    ) -> None:
        """Validate location movement constraints."""
        from app.modules.locations.dependencies import validate_can_move_location

        await validate_can_move_location(user_id, location_id, new_parent_id, self.session)

