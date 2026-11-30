"""Repository for Asset Hierarchy recursive and relational queries."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.assets.models.asset import Asset
from app.modules.assets.schemas.hierarchy import AssetHierarchyNode


class HierarchyRepository:
    """Encapsulates hierarchy and recursive traversal queries for core.assets."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_asset(self, organization_id: UUID, asset_id: UUID) -> Asset | None:
        """Retrieve an asset by ID within an organization."""
        stmt = select(Asset).where(
            Asset.id == asset_id,
            Asset.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_direct_parent(self, organization_id: UUID, asset_id: UUID) -> Asset | None:
        """Retrieve direct parent of an asset."""
        stmt = (
            select(Asset)
            .join(Asset.children)
            .where(
                Asset.children.property.mapper.class_.id == asset_id,
                Asset.organization_id == organization_id,
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_direct_children(self, organization_id: UUID, asset_id: UUID) -> list[Asset]:
        """Retrieve direct children of an asset ordered by name."""
        stmt = (
            select(Asset)
            .where(
                Asset.parent_asset_id == asset_id,
                Asset.organization_id == organization_id,
            )
            .order_by(Asset.name.asc())
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_parent_ancestry(
        self, organization_id: UUID, asset_id: UUID
    ) -> list[AssetHierarchyNode]:
        """Traverse upwards to retrieve the complete parent ancestry of an asset.

        Uses a recursive CTE with cycle protection (path array check) and
        returns results ordered from immediate parent (depth=1) upwards to the root.
        """
        query = text(
            """
            WITH RECURSIVE ancestry AS (
                SELECT
                    id, organization_id, asset_code, name, asset_level, status,
                    parent_asset_id, location_id, 0 AS depth, ARRAY[id] AS path
                FROM core.assets
                WHERE id = :asset_id AND organization_id = :org_id
                UNION ALL
                SELECT
                    p.id, p.organization_id, p.asset_code, p.name, p.asset_level, p.status,
                    p.parent_asset_id, p.location_id, anc.depth + 1, anc.path || p.id
                FROM core.assets p
                JOIN ancestry anc ON p.id = anc.parent_asset_id
                WHERE p.organization_id = :org_id
                  AND NOT (p.id = ANY(anc.path))
            )
            SELECT
                id, organization_id, asset_code, name, asset_level, status,
                parent_asset_id, location_id, depth
            FROM ancestry
            WHERE depth > 0
            ORDER BY depth ASC;
            """
        )
        res = await self.session.execute(query, {"asset_id": asset_id, "org_id": organization_id})
        rows = res.mappings().all()
        return [AssetHierarchyNode.model_validate(dict(r)) for r in rows]

    async def get_descendant_subtree(
        self, organization_id: UUID, asset_id: UUID
    ) -> list[AssetHierarchyNode]:
        """Traverse downwards to retrieve the complete descendant subtree of an asset.

        Uses a recursive CTE with cycle protection (path array check) and
        returns results ordered by depth ascending, then name ascending.
        """
        query = text(
            """
            WITH RECURSIVE descendants AS (
                SELECT
                    id, organization_id, asset_code, name, asset_level, status,
                    parent_asset_id, location_id, 0 AS depth, ARRAY[id] AS path
                FROM core.assets
                WHERE id = :asset_id AND organization_id = :org_id
                UNION ALL
                SELECT
                    c.id, c.organization_id, c.asset_code, c.name, c.asset_level, c.status,
                    c.parent_asset_id, c.location_id, d.depth + 1, d.path || c.id
                FROM core.assets c
                JOIN descendants d ON c.parent_asset_id = d.id
                WHERE c.organization_id = :org_id
                  AND NOT (c.id = ANY(d.path))
            )
            SELECT
                id, organization_id, asset_code, name, asset_level, status,
                parent_asset_id, location_id, depth
            FROM descendants
            WHERE depth > 0
            ORDER BY depth ASC, name ASC;
            """
        )
        res = await self.session.execute(query, {"asset_id": asset_id, "org_id": organization_id})
        rows = res.mappings().all()
        return [AssetHierarchyNode.model_validate(dict(r)) for r in rows]

    async def is_descendant(
        self,
        organization_id: UUID,
        candidate_descendant_id: UUID,
        ancestor_asset_id: UUID,
    ) -> bool:
        """Check whether candidate_descendant_id is already a descendant of ancestor_asset_id.

        Used for fast cycle detection before re-parenting.
        """
        query = text(
            """
            WITH RECURSIVE descendants AS (
                SELECT id, parent_asset_id, ARRAY[id] AS path
                FROM core.assets
                WHERE id = :ancestor_asset_id AND organization_id = :org_id
                UNION ALL
                SELECT c.id, c.parent_asset_id, d.path || c.id
                FROM core.assets c
                JOIN descendants d ON c.parent_asset_id = d.id
                WHERE c.organization_id = :org_id
                  AND NOT (c.id = ANY(d.path))
            )
            SELECT 1 FROM descendants
            WHERE id = :candidate_descendant_id AND id != :ancestor_asset_id
            LIMIT 1;
            """
        )
        res = await self.session.execute(
            query,
            {
                "ancestor_asset_id": ancestor_asset_id,
                "candidate_descendant_id": candidate_descendant_id,
                "org_id": organization_id,
            },
        )
        return res.scalar_one_or_none() is not None
