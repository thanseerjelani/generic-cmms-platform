"""Repository for Asset Master database operations."""

from __future__ import annotations

from typing import Any, ClassVar
from uuid import UUID

from sqlalchemy import case, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.assets.enums import AssetStatus, CriticalityRating
from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_attachment import AssetAttachment
from app.modules.assets.models.asset_status_history import AssetStatusHistory
from app.modules.attachments.models.file_object import FileObject
from app.modules.identity.models import User
from app.modules.locations.models.location import LocationAttachment


class AssetRepository:
    """Encapsulates SQL persistence, filtering, and aggregations for core.assets."""

    SORT_ALLOWLIST: ClassVar[dict[str, Any]] = {
        "name": Asset.name,
        "asset_code": Asset.asset_code,
        "status": Asset.status,
        "asset_level": Asset.asset_level,
        "criticality_rating": Asset.criticality_rating,
        "created_at": Asset.created_at,
        "updated_at": Asset.updated_at,
    }

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def acquire_hierarchy_lock(self) -> None:
        """Acquire a transaction-level advisory lock serializing asset hierarchy mutations."""
        await self.session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext('core.assets.hierarchy'));")
        )

    async def create(self, asset: Asset) -> Asset:
        """Persist a new Asset entity."""
        self.session.add(asset)
        await self.session.flush()
        return asset

    async def get_by_id(
        self,
        organization_id: UUID,
        asset_id: UUID,
        *,
        for_update: bool = False,
    ) -> Asset | None:
        """Retrieve an asset by UUID with full relational associations."""
        stmt = (
            select(Asset)
            .where(
                Asset.id == asset_id,
                Asset.organization_id == organization_id,
            )
            .options(
                selectinload(Asset.category),
                selectinload(Asset.location),
                selectinload(Asset.department),
                selectinload(Asset.parent),
                selectinload(Asset.children),
            )
        )
        if for_update:
            stmt = stmt.with_for_update()
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_code(self, organization_id: UUID, asset_code: str) -> Asset | None:
        """Retrieve an asset by case-insensitive asset code."""
        stmt = (
            select(Asset)
            .where(
                Asset.organization_id == organization_id,
                func.lower(Asset.asset_code) == asset_code.strip().lower(),
            )
            .options(
                selectinload(Asset.category),
                selectinload(Asset.location),
                selectinload(Asset.department),
                selectinload(Asset.parent),
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    def _build_filter_clauses(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        category_id: UUID | None = None,
        is_category_unassigned: bool = False,
        asset_level: str | None = None,
        criticality_rating: str | None = None,
        location_ids: list[UUID] | None = None,
        is_location_unassigned: bool = False,
        department_id: UUID | None = None,
        parent_asset_id: UUID | None = None,
        manufacturer: str | None = None,
    ) -> list[Any]:
        """Construct reusable SQL filter clauses for asset list and summary queries."""
        clauses: list[Any] = [Asset.organization_id == organization_id]

        if search and search.strip():
            term = f"%{search.strip()}%"
            clauses.append(
                or_(
                    Asset.asset_code.ilike(term),
                    Asset.name.ilike(term),
                    Asset.description.ilike(term),
                    Asset.manufacturer.ilike(term),
                    Asset.model.ilike(term),
                    Asset.serial_number.ilike(term),
                )
            )

        if is_category_unassigned:
            clauses.append(Asset.category_id.is_(None))
        elif category_id is not None:
            clauses.append(Asset.category_id == category_id)

        if asset_level:
            clauses.append(Asset.asset_level == asset_level)

        if criticality_rating:
            clauses.append(Asset.criticality_rating == criticality_rating)

        if is_location_unassigned:
            clauses.append(Asset.location_id.is_(None))
        elif location_ids is not None:
            clauses.append(Asset.location_id.in_(location_ids))

        if department_id is not None:
            clauses.append(Asset.department_id == department_id)

        if parent_asset_id is not None:
            clauses.append(Asset.parent_asset_id == parent_asset_id)

        if manufacturer and manufacturer.strip():
            clauses.append(Asset.manufacturer.ilike(f"%{manufacturer.strip()}%"))

        return clauses

    async def list_assets(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        status: str | None = None,
        category_id: UUID | None = None,
        is_category_unassigned: bool = False,
        asset_level: str | None = None,
        criticality_rating: str | None = None,
        location_ids: list[UUID] | None = None,
        is_location_unassigned: bool = False,
        department_id: UUID | None = None,
        parent_asset_id: UUID | None = None,
        manufacturer: str | None = None,
        is_archived: bool | None = False,
        include_archived: bool = False,
        sort_by: str = "created_at",
        sort_desc: bool = True,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[Asset], int]:
        """Query paginated assets with search and multi-field filtering."""
        if not is_location_unassigned and location_ids is not None and len(location_ids) == 0:
            return [], 0

        clauses = self._build_filter_clauses(
            organization_id,
            search=search,
            category_id=category_id,
            is_category_unassigned=is_category_unassigned,
            asset_level=asset_level,
            criticality_rating=criticality_rating,
            location_ids=location_ids,
            is_location_unassigned=is_location_unassigned,
            department_id=department_id,
            parent_asset_id=parent_asset_id,
            manufacturer=manufacturer,
        )

        stmt = select(Asset).where(*clauses)
        count_stmt = select(func.count()).select_from(Asset).where(*clauses)

        # Status filter (specific to listing)
        if status:
            stmt = stmt.where(Asset.status == status)
            count_stmt = count_stmt.where(Asset.status == status)

        # Archive state filtering
        if not include_archived:
            if is_archived is True:
                stmt = stmt.where(Asset.archived_at.is_not(None))
                count_stmt = count_stmt.where(Asset.archived_at.is_not(None))
            else:
                stmt = stmt.where(Asset.archived_at.is_(None))
                count_stmt = count_stmt.where(Asset.archived_at.is_(None))

        # Count total matches
        total_res = await self.session.execute(count_stmt)
        total = total_res.scalar_one()

        # Sorting
        sort_col = self.SORT_ALLOWLIST.get(sort_by, Asset.created_at)
        order_expr = sort_col.desc() if sort_desc else sort_col.asc()
        stmt = stmt.order_by(order_expr, Asset.id.asc())

        # Pagination
        offset = max(0, (page - 1) * page_size)
        stmt = (
            stmt.offset(offset)
            .limit(page_size)
            .options(
                selectinload(Asset.category),
                selectinload(Asset.location),
                selectinload(Asset.department),
                selectinload(Asset.parent),
            )
        )

        res = await self.session.execute(stmt)
        return list(res.scalars().all()), total

    async def get_summary(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        category_id: UUID | None = None,
        is_category_unassigned: bool = False,
        asset_level: str | None = None,
        criticality_rating: str | None = None,
        location_ids: list[UUID] | None = None,
        is_location_unassigned: bool = False,
        department_id: UUID | None = None,
        parent_asset_id: UUID | None = None,
        manufacturer: str | None = None,
    ) -> dict[str, Any]:
        """Compute database-aggregated counts and distribution metrics with filter parity."""
        if not is_location_unassigned and location_ids is not None and len(location_ids) == 0:
            return {
                "total_assets": 0,
                "active_assets": 0,
                "inactive_assets": 0,
                "under_maintenance_assets": 0,
                "decommissioned_assets": 0,
                "archived_assets": 0,
                "unassigned_category_assets": 0,
                "criticality_distribution": {
                    "LOW": 0,
                    "MEDIUM": 0,
                    "HIGH": 0,
                    "CRITICAL": 0,
                    "UNASSIGNED": 0,
                },
            }

        clauses = self._build_filter_clauses(
            organization_id,
            search=search,
            category_id=category_id,
            is_category_unassigned=is_category_unassigned,
            asset_level=asset_level,
            criticality_rating=criticality_rating,
            location_ids=location_ids,
            is_location_unassigned=is_location_unassigned,
            department_id=department_id,
            parent_asset_id=parent_asset_id,
            manufacturer=manufacturer,
        )

        stmt = select(
            func.count(case((Asset.archived_at.is_(None), 1))).label("total"),
            func.count(
                case(
                    (
                        (Asset.status == AssetStatus.ACTIVE.value) & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("active"),
            func.count(
                case(
                    (
                        (Asset.status == AssetStatus.INACTIVE.value) & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("inactive"),
            func.count(
                case(
                    (
                        (Asset.status == AssetStatus.UNDER_MAINTENANCE.value)
                        & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("under_maintenance"),
            func.count(
                case(
                    (
                        (Asset.status == AssetStatus.DECOMMISSIONED.value)
                        & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("decommissioned"),
            func.count(case((Asset.archived_at.is_not(None), 1))).label("archived"),
            func.count(
                case(((Asset.category_id.is_(None)) & Asset.archived_at.is_(None), 1))
            ).label("unassigned_category"),
            func.count(
                case(
                    (
                        (Asset.criticality_rating == CriticalityRating.LOW.value)
                        & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("crit_low"),
            func.count(
                case(
                    (
                        (Asset.criticality_rating == CriticalityRating.MEDIUM.value)
                        & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("crit_medium"),
            func.count(
                case(
                    (
                        (Asset.criticality_rating == CriticalityRating.HIGH.value)
                        & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("crit_high"),
            func.count(
                case(
                    (
                        (Asset.criticality_rating == CriticalityRating.CRITICAL.value)
                        & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("crit_critical"),
            func.count(
                case(
                    (
                        Asset.criticality_rating.is_(None) & Asset.archived_at.is_(None),
                        1,
                    )
                )
            ).label("crit_unassigned"),
        ).where(*clauses)

        res = await self.session.execute(stmt)
        row = res.one()

        return {
            "total_assets": row.total,
            "active_assets": row.active,
            "inactive_assets": row.inactive,
            "under_maintenance_assets": row.under_maintenance,
            "decommissioned_assets": row.decommissioned,
            "archived_assets": row.archived,
            "unassigned_category_assets": row.unassigned_category,
            "criticality_distribution": {
                "LOW": row.crit_low,
                "MEDIUM": row.crit_medium,
                "HIGH": row.crit_high,
                "CRITICAL": row.crit_critical,
                "UNASSIGNED": row.crit_unassigned,
            },
        }

    async def add_status_history(self, entry: AssetStatusHistory) -> AssetStatusHistory:
        """Record an operational status change event."""
        self.session.add(entry)
        await self.session.flush()
        return entry

    async def get_status_history(
        self,
        organization_id: UUID,
        asset_id: UUID,
        *,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[AssetStatusHistory], int]:
        """Fetch immutable status transition records for an asset, newest first."""
        base_where = [
            AssetStatusHistory.organization_id == organization_id,
            AssetStatusHistory.asset_id == asset_id,
        ]
        count_stmt = select(func.count()).select_from(AssetStatusHistory).where(*base_where)
        total_res = await self.session.execute(count_stmt)
        total = total_res.scalar_one()

        offset = max(0, (page - 1) * page_size)
        stmt = (
            select(AssetStatusHistory)
            .where(*base_where)
            .order_by(AssetStatusHistory.changed_at.desc(), AssetStatusHistory.id.desc())
            .offset(offset)
            .limit(page_size)
            .options(selectinload(AssetStatusHistory.changed_by_user))
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all()), total

    async def count_active_children(self, organization_id: UUID, asset_id: UUID) -> int:
        """Count active (non-archived) children under this asset."""
        stmt = (
            select(func.count())
            .select_from(Asset)
            .where(
                Asset.organization_id == organization_id,
                Asset.parent_asset_id == asset_id,
                Asset.archived_at.is_(None),
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one()

    async def lock_assets_ordered(
        self,
        organization_id: UUID,
        asset_id_a: UUID,
        asset_id_b: UUID,
    ) -> None:
        """Acquire row-level exclusive locks in deterministic UUID order to prevent deadlocks."""
        ordered_ids = sorted([asset_id_a, asset_id_b])
        for target_id in ordered_ids:
            stmt = (
                select(Asset.id)
                .where(
                    Asset.id == target_id,
                    Asset.organization_id == organization_id,
                )
                .with_for_update()
            )
            await self.session.execute(stmt)

    async def get_attachments_for_asset(
        self,
        organization_id: UUID,
        asset_id: UUID,
    ) -> list[AssetAttachment]:
        """Fetch all attachments for an asset, ordered by sort_order and created_at."""
        stmt = (
            select(AssetAttachment)
            .join(Asset, AssetAttachment.asset_id == Asset.id)
            .where(
                Asset.organization_id == organization_id,
                AssetAttachment.asset_id == asset_id,
            )
            .order_by(AssetAttachment.sort_order, AssetAttachment.created_at)
            .options(
                selectinload(AssetAttachment.file_object).selectinload(FileObject.uploader)
            )
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_attachment(
        self,
        organization_id: UUID,
        asset_id: UUID,
        attachment_id: UUID,
    ) -> AssetAttachment | None:
        """Fetch a specific asset attachment."""
        stmt = (
            select(AssetAttachment)
            .join(Asset, AssetAttachment.asset_id == Asset.id)
            .where(
                Asset.organization_id == organization_id,
                AssetAttachment.asset_id == asset_id,
                AssetAttachment.id == attachment_id,
            )
            .options(
                selectinload(AssetAttachment.file_object).selectinload(FileObject.uploader)
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def add_attachment(
        self,
        asset_id: UUID,
        file_object_id: UUID,
        category: str = "DOCUMENT",
        caption: str | None = None,
        sort_order: int = 0,
    ) -> AssetAttachment:
        """Add an attachment link to an asset."""
        att = AssetAttachment(
            asset_id=asset_id,
            file_object_id=file_object_id,
            category=category,
            caption=caption,
            sort_order=sort_order,
        )
        self.session.add(att)
        await self.session.flush()
        return att

    async def remove_attachment(
        self,
        organization_id: UUID,
        asset_id: UUID,
        attachment_id: UUID,
    ) -> AssetAttachment | None:
        """Remove an asset attachment association."""
        att = await self.get_attachment(organization_id, asset_id, attachment_id)
        if att is not None:
            await self.session.delete(att)
            await self.session.flush()
            return att
        return None

    async def is_file_referenced_elsewhere(
        self,
        file_object_id: UUID,
        excluding_attachment_id: UUID | None = None,
    ) -> bool:
        """Check if file_object_id is attached to any other asset or location record."""
        stmt_assets = select(func.count(AssetAttachment.id)).where(
            AssetAttachment.file_object_id == file_object_id
        )
        if excluding_attachment_id:
            stmt_assets = stmt_assets.where(AssetAttachment.id != excluding_attachment_id)
        res_assets = await self.session.execute(stmt_assets)
        count_assets = res_assets.scalar_one() or 0

        stmt_locs = select(func.count(LocationAttachment.id)).where(
            LocationAttachment.file_object_id == file_object_id
        )
        res_locs = await self.session.execute(stmt_locs)
        count_locs = res_locs.scalar_one() or 0

        return (count_assets + count_locs) > 0

    async def list_available_files(
        self,
        organization_id: UUID,
        search: str | None = None,
        limit: int = 50,
    ) -> list[FileObject]:
        """Fetch file objects uploaded by members of caller's organization or attached to organization assets."""
        stmt = (
            select(FileObject)
            .distinct()
            .outerjoin(User, FileObject.uploaded_by_user_id == User.id)
            .outerjoin(AssetAttachment, AssetAttachment.file_object_id == FileObject.id)
            .outerjoin(Asset, AssetAttachment.asset_id == Asset.id)
            .where(
                or_(
                    User.organization_id == organization_id,
                    Asset.organization_id == organization_id,
                )
            )
            .order_by(FileObject.created_at.desc())
            .limit(limit)
            .options(selectinload(FileObject.uploader))
        )
        if search:
            stmt = stmt.where(FileObject.file_name.ilike(f"%{search.strip()}%"))
        res = await self.session.execute(stmt)
        return list(res.scalars().all())
