"""Service layer orchestrating Asset Master lifecycle, business rules, and mutations."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select, text

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.modules.assets.code_generator import generate_asset_code
from app.modules.assets.exceptions import (
    AssetArchivedError,
    AssetHasActiveChildrenError,
    AssetNotFoundError,
    AssetStatusNoopError,
    CategoryArchivedError,
    CategoryNotFoundError,
    LocationInactiveError,
    LocationLeafRequiredError,
    LocationMandatoryError,
    LocationNotFoundError,
    ParentAssetNotFoundError,
)
from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_attachment import AssetAttachment
from app.modules.assets.models.asset_status_history import AssetStatusHistory
from app.modules.assets.repositories.asset_repository import AssetRepository
from app.modules.assets.repositories.category_repository import CategoryRepository
from app.modules.assets.schemas.asset import (
    AssetCreateRequest,
    AssetDetailOut,
    AssetListOut,
    AssetStatusChangeRequest,
    AssetSummaryOut,
    AssetUpdateRequest,
    CategorySummary,
    ChildAssetSummary,
    LocationSummary,
    PaginatedAssetListResponse,
    ParentAssetSummary,
)
from app.modules.assets.schemas.public_asset import (
    PublicAssetCategorySummary,
    PublicAssetLocationSummary,
    PublicAssetOut,
)
from app.modules.assets.services.qr_service import build_asset_scan_url
from app.modules.assets.schemas.attachment import AssetAttachmentOut, AvailableFileOut
from app.modules.assets.schemas.hierarchy import AssetHierarchyNode
from app.modules.assets.schemas.status_history import AssetStatusHistoryOut
from app.modules.assets.services.hierarchy_service import HierarchyService
from app.modules.attachments.services.file_service import FileManagementService
from app.modules.documents.service import DocumentService
from app.modules.identity.models import OrganizationSetting
from app.modules.locations.models.location import Location
from app.modules.locations.repositories.location_repository import LocationRepository


class AssetService:
    """Core domain service for Asset management and operational workflows."""

    def __init__(
        self,
        repo: AssetRepository,
        category_repo: CategoryRepository,
        hierarchy_service: HierarchyService,
        location_repo: LocationRepository | None = None,
    ) -> None:
        self.repo = repo
        self.category_repo = category_repo
        self.hierarchy_service = hierarchy_service
        self.location_repo = location_repo or LocationRepository(repo.session)
        self.file_service = FileManagementService(repo.session)
        self.document_service = DocumentService(repo.session)

    # -------------------------------------------------------------------------
    # Converters
    # -------------------------------------------------------------------------

    @staticmethod
    def _to_list_out(
        asset: Asset,
        scoped_location_ids: set[UUID] | None = None,
    ) -> AssetListOut:
        # If user has restricted location scope, suppress parent if it is outside permitted scope
        parent_summary: ParentAssetSummary | None = None
        if asset.parent is not None:
            if scoped_location_ids is None or (
                asset.parent.location_id is not None
                and asset.parent.location_id in scoped_location_ids
            ):
                parent_summary = ParentAssetSummary(
                    id=asset.parent.id,
                    asset_code=asset.parent.asset_code,
                    name=asset.parent.name,
                    asset_level=asset.parent.asset_level,
                )

        return AssetListOut(
            id=asset.id,
            organization_id=asset.organization_id,
            asset_code=asset.asset_code,
            name=asset.name,
            category=(
                CategorySummary(id=asset.category.id, name=asset.category.name)
                if asset.category is not None
                else None
            ),
            asset_level=asset.asset_level,
            status=asset.status,
            criticality_rating=asset.criticality_rating,
            location=(
                LocationSummary(
                    id=asset.location.id,
                    location_code=asset.location.location_code,
                    name=asset.location.name,
                )
                if asset.location is not None
                else None
            ),
            parent=parent_summary,
            manufacturer=asset.manufacturer,
            model=asset.model,
            serial_number=asset.serial_number,
            is_archived=asset.archived_at is not None,
            created_at=asset.created_at,
            updated_at=asset.updated_at,
        )

    @staticmethod
    def _to_detail_out(
        asset: Asset,
        scoped_location_ids: set[UUID] | None = None,
    ) -> AssetDetailOut:
        # Filter children by non-archived AND location scope if restricted
        if scoped_location_ids is not None:
            children_summaries = [
                ChildAssetSummary(
                    id=child.id,
                    asset_code=child.asset_code,
                    name=child.name,
                    asset_level=child.asset_level,
                    status=child.status,
                )
                for child in getattr(asset, "children", [])
                if child.archived_at is None
                and child.location_id is not None
                and child.location_id in scoped_location_ids
            ]
            parent_summary = (
                ParentAssetSummary(
                    id=asset.parent.id,
                    asset_code=asset.parent.asset_code,
                    name=asset.parent.name,
                    asset_level=asset.parent.asset_level,
                )
                if asset.parent is not None
                and asset.parent.location_id is not None
                and asset.parent.location_id in scoped_location_ids
                else None
            )
        else:
            children_summaries = [
                ChildAssetSummary(
                    id=child.id,
                    asset_code=child.asset_code,
                    name=child.name,
                    asset_level=child.asset_level,
                    status=child.status,
                )
                for child in getattr(asset, "children", [])
                if child.archived_at is None
            ]
            parent_summary = (
                ParentAssetSummary(
                    id=asset.parent.id,
                    asset_code=asset.parent.asset_code,
                    name=asset.parent.name,
                    asset_level=asset.parent.asset_level,
                )
                if asset.parent is not None
                else None
            )
        return AssetDetailOut(
            id=asset.id,
            organization_id=asset.organization_id,
            asset_code=asset.asset_code,
            name=asset.name,
            description=asset.description,
            category=(
                CategorySummary(id=asset.category.id, name=asset.category.name)
                if asset.category is not None
                else None
            ),
            asset_level=asset.asset_level,
            status=asset.status,
            technical_specifications=asset.technical_specifications,
            manufacturer=asset.manufacturer,
            model=asset.model,
            serial_number=asset.serial_number,
            year_of_manufacture=asset.year_of_manufacture,
            criticality_rating=asset.criticality_rating,
            installation_date=asset.installation_date,
            commissioning_date=asset.commissioning_date,
            last_maintenance_date=asset.last_maintenance_date,
            next_maintenance_date=asset.next_maintenance_date,
            maintenance_type=asset.maintenance_type,
            planned_production_time_hours=asset.planned_production_time_hours,
            ideal_cycle_time_minutes=asset.ideal_cycle_time_minutes,
            design_capacity=asset.design_capacity,
            capacity_unit=asset.capacity_unit,
            parent=parent_summary,
            location=(
                LocationSummary(
                    id=asset.location.id,
                    location_code=asset.location.location_code,
                    name=asset.location.name,
                )
                if asset.location is not None
                else None
            ),
            children=children_summaries,
            is_archived=asset.archived_at is not None,
            archived_at=asset.archived_at,
            created_by_user_id=asset.created_by_user_id,
            updated_by_user_id=asset.updated_by_user_id,
            created_at=asset.created_at,
            updated_at=asset.updated_at,
        )

    # -------------------------------------------------------------------------
    # Validation helpers
    # -------------------------------------------------------------------------

    async def _validate_category(self, organization_id: UUID, category_id: UUID | None) -> None:
        if category_id is None:
            return
        cat = await self.category_repo.get_by_id(organization_id, category_id)
        if cat is None:
            raise CategoryNotFoundError(f"Asset category '{category_id}' was not found.")
        if not cat.is_active or cat.archived_at is not None:
            raise CategoryArchivedError(f"Cannot assign archived category '{cat.name}'.")

    async def _validate_location(
        self, organization_id: UUID, location_id: UUID | None
    ) -> Location | None:
        cfg_stmt = select(OrganizationSetting).where(
            OrganizationSetting.organization_id == organization_id
        )
        cfg_res = await self.repo.session.execute(cfg_stmt)
        cfg = cfg_res.scalar_one_or_none()

        mandatory_site = cfg.mandatory_site_for_assets if cfg else False
        # Assets may only be linked to leaf locations (no active child locations).
        only_leaf = True

        if location_id is None:
            if mandatory_site:
                raise LocationMandatoryError(
                    "Location assignment is mandatory for assets by organization policy."
                )
            return None

        loc_stmt = select(Location).where(Location.id == location_id)
        loc_res = await self.repo.session.execute(loc_stmt)
        loc = loc_res.scalar_one_or_none()
        if loc is None:
            raise LocationNotFoundError(f"Location '{location_id}' was not found.")

        if loc.status != "ACTIVE":
            raise LocationInactiveError(
                f"Location '{loc.name}' is {loc.status.lower()} and cannot accept asset assignment."
            )

        if only_leaf:
            child_count_stmt = (
                select(func.count())
                .select_from(Location)
                .where(
                    Location.parent_location_id == location_id,
                    Location.status != "ARCHIVED",
                )
            )
            child_count_res = await self.repo.session.execute(child_count_stmt)
            if child_count_res.scalar_one() > 0:
                raise LocationLeafRequiredError(
                    "Assets can only be assigned to leaf locations "
                    "(locations with no active child locations)."
                )

        return loc

    async def _resolve_location_ids(
        self,
        root_location_id: UUID,
        include_descendants: bool = True,
    ) -> list[UUID]:
        loc_stmt = select(Location.id).where(Location.id == root_location_id)
        loc_res = await self.repo.session.execute(loc_stmt)
        if loc_res.scalar_one_or_none() is None:
            return []

        if not include_descendants:
            return [root_location_id]

        stmt = text(
            """
            WITH RECURSIVE loc_tree AS (
                SELECT id FROM core.locations
                WHERE id = :root_id AND status != 'ARCHIVED'
                UNION ALL
                SELECT l.id FROM core.locations l
                JOIN loc_tree lt ON l.parent_location_id = lt.id
                WHERE l.status != 'ARCHIVED'
            )
            SELECT id FROM loc_tree;
            """
        )
        res = await self.repo.session.execute(stmt, {"root_id": root_location_id})
        return [row[0] for row in res.fetchall()]

    async def _assert_asset_in_scope(self, user_id: UUID, asset: Asset) -> None:
        """Verify that an existing asset is within the user's location scope.

        Raises AssetNotFoundError (404) if the user has restricted location scope
        and the asset has no location or is located outside their permitted locations.
        """
        is_global = await self.location_repo.is_user_globally_scoped(user_id)
        if is_global:
            return

        if asset.location_id is None:
            raise AssetNotFoundError(f"Asset '{asset.id}' was not found.")

        in_scope = await self.location_repo.is_location_in_user_scope(user_id, asset.location_id)
        if not in_scope:
            raise AssetNotFoundError(f"Asset '{asset.id}' was not found.")

    async def _resolve_permitted_location_ids(
        self,
        user_id: UUID,
        location_id: UUID | None,
        include_descendant_locations: bool,
        is_location_unassigned: bool,
    ) -> tuple[list[UUID] | None, bool]:
        """Resolve effective location filter IDs respecting user's location scope.

        Returns:
            (location_ids, is_empty_result)
        """
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        if scoped_ids is not None:
            # 1. Restricted users cannot access unassigned assets
            if is_location_unassigned:
                return ([], True)

            # 2. If user requested a specific location filter
            if location_id is not None:
                if location_id not in scoped_ids:
                    return ([], True)
                if include_descendant_locations:
                    descendant_ids = await self._resolve_location_ids(
                        location_id, include_descendants=True
                    )
                    permitted = [lid for lid in descendant_ids if lid in scoped_ids]
                    return (permitted, len(permitted) == 0)
                else:
                    return ([location_id], False)

            # 3. User requested "All Locations" (location_id is None)
            if not scoped_ids:
                return ([], True)
            return (list(scoped_ids), False)

        else:
            # User is GLOBAL
            if is_location_unassigned:
                return (None, False)

            if location_id is not None:
                loc_ids = await self._resolve_location_ids(
                    location_id, include_descendants=include_descendant_locations
                )
                if not loc_ids:
                    return ([], True)
                return (loc_ids, False)

            return (None, False)

    # -------------------------------------------------------------------------
    # Core Operations
    # -------------------------------------------------------------------------

    async def create_asset(
        self,
        organization_id: UUID,
        user_id: UUID,
        payload: AssetCreateRequest,
    ) -> AssetDetailOut:
        """Create a new Asset Master record within the organization."""
        # 1. Validate Category
        await self._validate_category(organization_id, payload.category_id)

        # 2. Validate User Location Scope
        is_global = await self.location_repo.is_user_globally_scoped(user_id)
        if not is_global:
            if payload.location_id is None:
                raise LocationMandatoryError(
                    "Location assignment is mandatory for users with restricted location scope."
                )
            in_scope = await self.location_repo.is_location_in_user_scope(
                user_id, payload.location_id
            )
            if not in_scope:
                raise LocationNotFoundError(f"Location '{payload.location_id}' was not found.")

        # 3. Validate Location (Policy & Status)
        await self._validate_location(organization_id, payload.location_id)

        # 4. Validate Parent (Advisory lock serialized)
        if payload.parent_asset_id is not None:
            await self.repo.acquire_hierarchy_lock()
            if not is_global:
                parent = await self.repo.get_by_id(organization_id, payload.parent_asset_id)
                if parent is None:
                    raise ParentAssetNotFoundError(
                        f"Parent asset '{payload.parent_asset_id}' was not found."
                    )
                await self._assert_asset_in_scope(user_id, parent)
            await self.hierarchy_service.validate_parent_assignment(
                organization_id=organization_id,
                asset_id=UUID("00000000-0000-0000-0000-000000000000"),  # brand new entity
                proposed_parent_id=payload.parent_asset_id,
            )

        # 5. Resolve user-provided Asset Code or auto-generate sequentially
        if payload.asset_code:
            asset_code = payload.asset_code.strip()
            existing_code = await self.repo.get_by_code_global(asset_code)
            if existing_code is not None:
                raise ConflictError(f"Asset code '{asset_code}' already exists.")
        else:
            asset_code = await generate_asset_code(self.repo.session)

        # 7. Instantiate entity
        asset = Asset(
            organization_id=organization_id,
            asset_code=asset_code,
            name=payload.name,
            description=payload.description,
            category_id=payload.category_id,
            asset_level=payload.asset_level.value,
            status=payload.status.value,
            technical_specifications=payload.technical_specifications,
            manufacturer=payload.manufacturer,
            model=payload.model,
            serial_number=payload.serial_number,
            year_of_manufacture=payload.year_of_manufacture,
            criticality_rating=(
                payload.criticality_rating.value if payload.criticality_rating else None
            ),
            installation_date=payload.installation_date,
            commissioning_date=payload.commissioning_date,
            last_maintenance_date=payload.last_maintenance_date,
            next_maintenance_date=payload.next_maintenance_date,
            maintenance_type=payload.maintenance_type,
            planned_production_time_hours=payload.planned_production_time_hours,
            ideal_cycle_time_minutes=payload.ideal_cycle_time_minutes,
            design_capacity=payload.design_capacity,
            capacity_unit=payload.capacity_unit,
            parent_asset_id=payload.parent_asset_id,
            location_id=payload.location_id,
            created_by_user_id=user_id,
            updated_by_user_id=user_id,
        )

        created = await self.repo.create(asset)
        created_id = created.id
        await self.repo.session.commit()
        fetched = await self.repo.get_by_id(organization_id, created_id)
        if fetched is None:
            raise AssetNotFoundError("Failed to retrieve created asset.")
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        return self._to_detail_out(fetched, scoped_location_ids=scoped_ids)

    async def list_assets(
        self,
        organization_id: UUID,
        user_id: UUID | None = None,
        *,
        search: str | None = None,
        status: str | None = None,
        category_id: UUID | None = None,
        is_category_unassigned: bool = False,
        asset_level: str | None = None,
        criticality_rating: str | None = None,
        location_id: UUID | None = None,
        include_descendant_locations: bool = True,
        is_location_unassigned: bool = False,
        parent_asset_id: UUID | None = None,
        manufacturer: str | None = None,
        is_archived: bool | None = False,
        include_archived: bool = False,
        sort_by: str = "created_at",
        sort_desc: bool = True,
        page: int = 1,
        page_size: int = 50,
    ) -> PaginatedAssetListResponse:
        """Query paginated asset records matching filters with user scope enforcement."""
        location_ids: list[UUID] | None = None
        scoped_ids: set[UUID] | None = None
        if user_id is not None:
            scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
            location_ids, is_empty = await self._resolve_permitted_location_ids(
                user_id, location_id, include_descendant_locations, is_location_unassigned
            )
            if is_empty:
                return PaginatedAssetListResponse(
                    items=[],
                    total=0,
                    page=page,
                    page_size=page_size,
                    total_pages=0,
                )
        elif is_location_unassigned:
            location_ids = None
        elif location_id is not None:
            location_ids = await self._resolve_location_ids(
                location_id, include_descendants=include_descendant_locations
            )
            if not location_ids:
                return PaginatedAssetListResponse(
                    items=[],
                    total=0,
                    page=page,
                    page_size=page_size,
                    total_pages=0,
                )

        items, total = await self.repo.list_assets(
            organization_id,
            search=search,
            status=status,
            category_id=category_id,
            is_category_unassigned=is_category_unassigned,
            asset_level=asset_level,
            criticality_rating=criticality_rating,
            location_ids=location_ids,
            is_location_unassigned=is_location_unassigned,
            parent_asset_id=parent_asset_id,
            manufacturer=manufacturer,
            is_archived=is_archived,
            include_archived=include_archived,
            sort_by=sort_by,
            sort_desc=sort_desc,
            page=page,
            page_size=page_size,
        )

        total_pages = math.ceil(total / page_size) if total > 0 else 0
        return PaginatedAssetListResponse(
            items=[self._to_list_out(a, scoped_location_ids=scoped_ids) for a in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_asset(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID | None = None,
    ) -> AssetDetailOut:
        """Retrieve complete asset details by UUID with optional user scope enforcement."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        scoped_ids: set[UUID] | None = None
        if user_id is not None:
            await self._assert_asset_in_scope(user_id, asset)
            scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        return self._to_detail_out(asset, scoped_location_ids=scoped_ids)

    async def get_public_asset_by_code(
        self,
        asset_code: str,
        *,
        public_base_url: str,
    ) -> PublicAssetOut:
        """Return a safe public projection for QR scan pages (no auth required).

        Archived assets are treated as not found so labels cannot expose retired
        equipment identity after archival.
        """
        code = asset_code.strip()
        if not code:
            raise AssetNotFoundError("Asset was not found.")

        asset = await self.repo.get_by_code_global(code)
        if asset is None or asset.archived_at is not None:
            raise AssetNotFoundError(f"Asset '{code}' was not found.")

        return PublicAssetOut(
            id=asset.id,
            asset_code=asset.asset_code,
            name=asset.name,
            description=asset.description,
            status=asset.status,
            asset_level=asset.asset_level,
            criticality_rating=asset.criticality_rating,
            manufacturer=asset.manufacturer,
            model=asset.model,
            serial_number=asset.serial_number,
            category=(
                PublicAssetCategorySummary(name=asset.category.name)
                if asset.category is not None
                else None
            ),
            location=(
                PublicAssetLocationSummary(
                    location_code=asset.location.location_code,
                    name=asset.location.name,
                )
                if asset.location is not None
                else None
            ),
            scan_url=build_asset_scan_url(
                public_base_url=public_base_url,
                asset_code=asset.asset_code,
            ),
        )

    async def update_asset(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID,
        payload: AssetUpdateRequest,
    ) -> AssetDetailOut:
        """Partially update an asset's editable fields."""
        asset = await self.repo.get_by_id(organization_id, asset_id, for_update=True)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        await self._assert_asset_in_scope(user_id, asset)

        if asset.archived_at is not None:
            raise AssetArchivedError("Cannot modify an archived asset.")

        data = payload.model_dump(exclude_unset=True)

        # Validate category if modified
        if "category_id" in data:
            new_cat_id = data["category_id"]
            await self._validate_category(organization_id, new_cat_id)
            asset.category_id = new_cat_id

        # Asset Level
        if "asset_level" in data and data["asset_level"] is not None:
            asset.asset_level = data["asset_level"].value

        # Criticality
        if "criticality_rating" in data:
            crit = data["criticality_rating"]
            asset.criticality_rating = crit.value if crit else None

        # General scalar updates
        for field in [
            "name",
            "description",
            "technical_specifications",
            "manufacturer",
            "model",
            "serial_number",
            "year_of_manufacture",
            "installation_date",
            "commissioning_date",
            "last_maintenance_date",
            "next_maintenance_date",
            "maintenance_type",
            "planned_production_time_hours",
            "ideal_cycle_time_minutes",
            "design_capacity",
            "capacity_unit",
        ]:
            if field in data:
                setattr(asset, field, data[field])

        if asset.design_capacity is not None and not asset.capacity_unit:
            raise ValidationError("capacity_unit is required when design_capacity is provided.")

        asset.updated_by_user_id = user_id
        asset.updated_at = datetime.now(timezone.utc)

        await self.repo.session.commit()
        refreshed = await self.repo.get_by_id(organization_id, asset.id)
        if refreshed is None:
            raise AssetNotFoundError("Failed to retrieve updated asset.")
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        return self._to_detail_out(refreshed, scoped_location_ids=scoped_ids)

    async def change_status(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID,
        payload: AssetStatusChangeRequest,
    ) -> AssetDetailOut:
        """Atomically transition operational status and record history."""
        asset = await self.repo.get_by_id(organization_id, asset_id, for_update=True)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        await self._assert_asset_in_scope(user_id, asset)

        if asset.archived_at is not None:
            raise AssetArchivedError("Cannot change status of an archived asset.")

        new_status_val = payload.new_status.value
        if asset.status == new_status_val:
            raise AssetStatusNoopError(
                f"Asset is already in the requested status '{new_status_val}'."
            )

        now = datetime.now(timezone.utc)
        history_entry = AssetStatusHistory(
            organization_id=organization_id,
            asset_id=asset.id,
            previous_status=asset.status,
            new_status=new_status_val,
            reason=payload.reason,
            changed_by_user_id=user_id,
            changed_at=now,
        )
        await self.repo.add_status_history(history_entry)

        asset.status = new_status_val
        asset.updated_by_user_id = user_id
        asset.updated_at = now

        await self.repo.session.commit()
        refreshed = await self.repo.get_by_id(organization_id, asset.id)
        if refreshed is None:
            raise AssetNotFoundError("Failed to retrieve updated asset.")
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        return self._to_detail_out(refreshed, scoped_location_ids=scoped_ids)

    async def assign_parent(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID,
        parent_asset_id: UUID,
    ) -> AssetDetailOut:
        """Assign parent asset with deadlock-safe locking, cycle detection, and scope check."""
        # 1. Acquire transaction advisory lock serializing all hierarchy mutations
        await self.repo.acquire_hierarchy_lock()

        # 2. Acquire row-level locks on both assets in deterministic order
        await self.repo.lock_assets_ordered(organization_id, asset_id, parent_asset_id)

        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        await self._assert_asset_in_scope(user_id, asset)

        if asset.archived_at is not None:
            raise AssetArchivedError("Cannot modify parent of an archived asset.")

        parent_asset = await self.repo.get_by_id(organization_id, parent_asset_id)
        if parent_asset is None:
            raise ParentAssetNotFoundError(f"Parent asset '{parent_asset_id}' was not found.")

        await self._assert_asset_in_scope(user_id, parent_asset)

        # Validate parent via Hierarchy Engine (checks cycle, self-parent, parent exists/archived)
        await self.hierarchy_service.validate_parent_assignment(
            organization_id=organization_id,
            asset_id=asset_id,
            proposed_parent_id=parent_asset_id,
        )

        asset.parent_asset_id = parent_asset_id
        asset.parent = parent_asset
        asset.updated_by_user_id = user_id
        asset.updated_at = datetime.now(timezone.utc)

        await self.repo.session.commit()
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        return self._to_detail_out(asset, scoped_location_ids=scoped_ids)

    async def remove_parent(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID,
    ) -> AssetDetailOut:
        """Remove parent assignment, making asset a root/standalone asset."""
        await self.repo.acquire_hierarchy_lock()

        asset = await self.repo.get_by_id(organization_id, asset_id, for_update=True)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        await self._assert_asset_in_scope(user_id, asset)

        if asset.archived_at is not None:
            raise AssetArchivedError("Cannot modify parent of an archived asset.")

        asset.parent_asset_id = None
        asset.parent = None
        asset.updated_by_user_id = user_id
        asset.updated_at = datetime.now(timezone.utc)

        await self.repo.session.commit()
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        return self._to_detail_out(asset, scoped_location_ids=scoped_ids)

    async def relocate_asset(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID,
        location_id: UUID | None,
    ) -> AssetDetailOut:
        """Relocate asset to a new physical location or clear its location if permitted."""
        asset = await self.repo.get_by_id(organization_id, asset_id, for_update=True)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        await self._assert_asset_in_scope(user_id, asset)

        if asset.archived_at is not None:
            raise AssetArchivedError("Cannot relocate an archived asset.")

        is_global = await self.location_repo.is_user_globally_scoped(user_id)
        if location_id is None:
            if not is_global:
                raise LocationMandatoryError(
                    "Location assignment is mandatory for users with restricted location scope."
                )
            await self._validate_location(organization_id, None)
            asset.location_id = None
            asset.location = None
        else:
            # Validate destination location scope for restricted users
            if not is_global:
                in_scope = await self.location_repo.is_location_in_user_scope(
                    user_id, location_id
                )
                if not in_scope:
                    raise LocationNotFoundError(f"Location '{location_id}' was not found.")

            loc = await self._validate_location(organization_id, location_id)
            asset.location_id = location_id
            asset.location = loc

        asset.updated_by_user_id = user_id
        asset.updated_at = datetime.now(timezone.utc)

        await self.repo.session.commit()
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        return self._to_detail_out(asset, scoped_location_ids=scoped_ids)

    async def archive_asset(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID,
    ) -> AssetDetailOut:
        """Soft-archive asset while preserving history and operational status."""
        asset = await self.repo.get_by_id(organization_id, asset_id, for_update=True)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        await self._assert_asset_in_scope(user_id, asset)
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)

        if asset.archived_at is not None:
            # Idempotent return
            return self._to_detail_out(asset, scoped_location_ids=scoped_ids)

        # Protection: block archiving if non-archived children exist
        active_children_count = await self.repo.count_active_children(organization_id, asset_id)
        if active_children_count > 0:
            raise AssetHasActiveChildrenError(
                f"Cannot archive asset '{asset.name}' because it has {active_children_count} "
                "active child asset(s). Reassign or archive children first."
            )

        now = datetime.now(timezone.utc)
        asset.archived_at = now
        asset.updated_by_user_id = user_id
        asset.updated_at = now

        await self.repo.session.commit()
        refreshed = await self.repo.get_by_id(organization_id, asset.id)
        if refreshed is None:
            raise AssetNotFoundError("Failed to retrieve updated asset.")
        return self._to_detail_out(refreshed, scoped_location_ids=scoped_ids)

    async def get_summary(
        self,
        organization_id: UUID,
        user_id: UUID | None = None,
        *,
        search: str | None = None,
        category_id: UUID | None = None,
        is_category_unassigned: bool = False,
        asset_level: str | None = None,
        criticality_rating: str | None = None,
        location_id: UUID | None = None,
        include_descendant_locations: bool = True,
        is_location_unassigned: bool = False,
        parent_asset_id: UUID | None = None,
        manufacturer: str | None = None,
    ) -> AssetSummaryOut:
        """Compute database-aggregated counts and distribution metrics with filter parity."""
        empty_summary = AssetSummaryOut(
            total_assets=0,
            active_assets=0,
            inactive_assets=0,
            under_maintenance_assets=0,
            decommissioned_assets=0,
            archived_assets=0,
            unassigned_category_assets=0,
            criticality_distribution={
                "LOW": 0,
                "MEDIUM": 0,
                "HIGH": 0,
                "CRITICAL": 0,
                "UNASSIGNED": 0,
            },
        )

        location_ids: list[UUID] | None = None
        if user_id is not None:
            location_ids, is_empty = await self._resolve_permitted_location_ids(
                user_id, location_id, include_descendant_locations, is_location_unassigned
            )
            if is_empty:
                return empty_summary
        elif is_location_unassigned:
            location_ids = None
        elif location_id is not None:
            location_ids = await self._resolve_location_ids(
                location_id, include_descendants=include_descendant_locations
            )
            if not location_ids:
                return empty_summary

        summary_dict = await self.repo.get_summary(
            organization_id,
            search=search,
            category_id=category_id,
            is_category_unassigned=is_category_unassigned,
            asset_level=asset_level,
            criticality_rating=criticality_rating,
            location_ids=location_ids,
            is_location_unassigned=is_location_unassigned,
            parent_asset_id=parent_asset_id,
            manufacturer=manufacturer,
        )
        return AssetSummaryOut(**summary_dict)

    async def get_status_history(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID | None = None,
        *,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[AssetStatusHistoryOut], int]:
        """Retrieve paginated status transition records for an asset."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        if user_id is not None:
            await self._assert_asset_in_scope(user_id, asset)

        history_rows, total = await self.repo.get_status_history(
            organization_id, asset_id, page=page, page_size=page_size
        )
        items = [
            AssetStatusHistoryOut(
                id=h.id,
                asset_id=h.asset_id,
                organization_id=h.organization_id,
                previous_status=h.previous_status,
                new_status=h.new_status,
                reason=h.reason,
                changed_by_user_id=h.changed_by_user_id,
                changed_by_name=(
                    h.changed_by_user.full_name if h.changed_by_user is not None else None
                ),
                changed_at=h.changed_at,
            )
            for h in history_rows
        ]
        return items, total

    async def get_hierarchy(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID | None = None,
    ) -> dict[str, list[AssetHierarchyNode]]:
        """Retrieve ancestry chain and descendant subtree."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")

        if user_id is not None:
            await self._assert_asset_in_scope(user_id, asset)

        ancestry = await self.hierarchy_service.get_parent_ancestry(organization_id, asset_id)
        descendants = await self.hierarchy_service.get_descendant_subtree(
            organization_id, asset_id
        )

        if user_id is not None:
            scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
            if scoped_ids is not None:
                # Suppress nodes situated outside caller's permitted location scope
                ancestry = [
                    node
                    for node in ancestry
                    if node.location_id is not None and node.location_id in scoped_ids
                ]
                descendants = [
                    node
                    for node in descendants
                    if node.location_id is not None and node.location_id in scoped_ids
                ]

        return {
            "ancestry": ancestry,
            "descendants": descendants,
        }

    # -------------------------------------------------------------------------
    # Asset Documents & Attachment Workflows
    # -------------------------------------------------------------------------

    @staticmethod
    def _to_attachment_out(att: AssetAttachment) -> AssetAttachmentOut:
        fo = att.file_object
        uploader_name = fo.uploader.full_name if fo and fo.uploader else None
        return AssetAttachmentOut(
            id=att.id,
            asset_id=att.asset_id,
            file_object_id=att.file_object_id,
            file_name=fo.file_name if fo else "document",
            content_type=fo.content_type if fo else "application/octet-stream",
            file_size_bytes=fo.file_size_bytes if fo else 0,
            checksum_sha256=fo.checksum_sha256 if fo else "",
            category=att.category,
            caption=att.caption,
            sort_order=att.sort_order,
            uploaded_by_user_id=fo.uploaded_by_user_id if fo else None,
            uploaded_by_name=uploader_name,
            created_at=att.created_at,
        )

    async def list_documents(
        self,
        organization_id: UUID,
        asset_id: UUID,
        user_id: UUID,
    ) -> list[AssetAttachmentOut]:
        """List all document attachments for an asset."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        await self._assert_asset_in_scope(user_id, asset)

        atts = await self.repo.get_attachments_for_asset(organization_id, asset_id)
        return [self._to_attachment_out(a) for a in atts]

    async def upload_document(
        self,
        organization_id: UUID,
        asset_id: UUID,
        file_name: str,
        content_type: str,
        data: bytes,
        category: str = "DOCUMENT",
        caption: str | None = None,
        sort_order: int = 0,
        user_id: UUID | None = None,
    ) -> AssetAttachmentOut:
        """Upload and attach a document to an asset via FileManagementService."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        if user_id is not None:
            await self._assert_asset_in_scope(user_id, asset)

        file_obj = await self.file_service.store_file(
            file_name=file_name,
            content_type=content_type,
            data=data,
            uploaded_by_user_id=user_id,
        )

        att = await self.repo.add_attachment(
            asset_id=asset_id,
            file_object_id=file_obj.id,
            category=category,
            caption=caption,
            sort_order=sort_order,
        )
        att.file_object = file_obj
        await self.document_service.publish_asset_attachment(
            organization_id,
            asset_id,
            file_obj,
            category=category,
            caption=caption,
            uploaded_by=user_id,
        )

        await self.file_service.repo.record_audit_log(
            event_code="ASSET_DOCUMENT_ATTACHED",
            actor_user_id=user_id,
            target_type="asset",
            target_id=asset_id,
            metadata={
                "attachment_id": str(att.id),
                "file_object_id": str(file_obj.id),
                "file_name": file_obj.file_name,
                "category": att.category,
            },
        )
        await self.repo.session.commit()
        return self._to_attachment_out(att)

    async def attach_existing_file(
        self,
        organization_id: UUID,
        asset_id: UUID,
        file_object_id: UUID,
        category: str = "DOCUMENT",
        caption: str | None = None,
        sort_order: int = 0,
        user_id: UUID | None = None,
    ) -> AssetAttachmentOut:
        """Link an existing file object to an asset."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        if user_id is not None:
            await self._assert_asset_in_scope(user_id, asset)

        locked_file = await self.file_service.lock_file(file_object_id)
        if locked_file is None:
            raise NotFoundError("File object not found.")

        # Check tenant boundary: verify user belongs to same organization
        if locked_file.uploader and locked_file.uploader.organization_id != organization_id:
            raise NotFoundError("File object not found in organization.")

        att = await self.repo.add_attachment(
            asset_id=asset_id,
            file_object_id=file_object_id,
            category=category,
            caption=caption,
            sort_order=sort_order,
        )
        att.file_object = locked_file
        await self.document_service.publish_asset_attachment(
            organization_id,
            asset_id,
            locked_file,
            category=category,
            caption=caption,
            uploaded_by=user_id,
        )

        await self.file_service.repo.record_audit_log(
            event_code="ASSET_DOCUMENT_ATTACHED",
            actor_user_id=user_id,
            target_type="asset",
            target_id=asset_id,
            metadata={
                "attachment_id": str(att.id),
                "file_object_id": str(file_object_id),
                "file_name": locked_file.file_name,
                "category": att.category,
            },
        )
        await self.repo.session.commit()
        return self._to_attachment_out(att)

    async def get_document_content(
        self,
        organization_id: UUID,
        asset_id: UUID,
        attachment_id: UUID,
        user_id: UUID | None = None,
    ) -> tuple[str, str, bytes]:
        """Fetch attachment file content, returning (file_name, content_type, binary_data)."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        if user_id is not None:
            await self._assert_asset_in_scope(user_id, asset)

        att = await self.repo.get_attachment(organization_id, asset_id, attachment_id)
        if att is None:
            raise NotFoundError("Attachment not found.")

        file_obj, data = await self.file_service.get_file_content(att.file_object_id)
        return file_obj.file_name, file_obj.content_type, data

    async def delete_document(
        self,
        organization_id: UUID,
        asset_id: UUID,
        attachment_id: UUID,
        user_id: UUID | None = None,
    ) -> None:
        """Detach document from asset and purge file if unreferenced elsewhere."""
        asset = await self.repo.get_by_id(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        if user_id is not None:
            await self._assert_asset_in_scope(user_id, asset)

        att = await self.repo.get_attachment(organization_id, asset_id, attachment_id)
        if att is None:
            raise NotFoundError("Attachment not found.")

        file_id = att.file_object_id
        locked_file = await self.file_service.lock_file(file_id)
        file_name = locked_file.file_name if locked_file else "unknown"

        await self.repo.remove_attachment(organization_id, asset_id, attachment_id)
        await self.document_service.unlink_asset_attachment(asset_id, file_id)

        await self.file_service.repo.record_audit_log(
            event_code="ASSET_DOCUMENT_DETACHED",
            actor_user_id=user_id,
            target_type="asset",
            target_id=asset_id,
            metadata={
                "attachment_id": str(attachment_id),
                "file_object_id": str(file_id),
                "file_name": file_name,
                "category": att.category,
            },
        )

        # Check if referenced elsewhere
        is_referenced = await self.repo.is_file_referenced_elsewhere(
            file_object_id=file_id, excluding_attachment_id=attachment_id
        )
        if not is_referenced:
            await self.file_service.delete_file(file_id, actor_user_id=user_id)

        await self.repo.session.commit()

    async def list_available_files(
        self,
        organization_id: UUID,
        search: str | None = None,
        user_id: UUID | None = None,
    ) -> list[AvailableFileOut]:
        """Fetch files available in the organization for attachment."""
        files = await self.repo.list_available_files(organization_id, search=search)
        return [
            AvailableFileOut(
                id=f.id,
                file_name=f.file_name,
                content_type=f.content_type,
                file_size_bytes=f.file_size_bytes,
                checksum_sha256=f.checksum_sha256,
                uploaded_by_name=f.uploader.full_name if f.uploader else None,
                created_at=f.created_at,
            )
            for f in files
        ]
