"""Service layer for Asset Hierarchy validation and traversal."""

from __future__ import annotations

from uuid import UUID

from app.modules.assets.exceptions import (
    AssetNotFoundError,
    CircularHierarchyError,
    ParentAssetArchivedError,
    ParentAssetNotFoundError,
    SelfParentingError,
)
from app.modules.assets.models.asset import Asset
from app.modules.assets.repositories.hierarchy_repository import HierarchyRepository
from app.modules.assets.schemas.hierarchy import AssetHierarchyNode


class HierarchyService:
    """Core domain validation and traversal service for the Asset Hierarchy engine."""

    def __init__(self, repo: HierarchyRepository) -> None:
        self.repo = repo

    async def validate_parent_assignment(
        self,
        organization_id: UUID,
        asset_id: UUID,
        proposed_parent_id: UUID | None,
    ) -> None:
        """Validate whether proposed_parent_id is an eligible parent for asset_id.

        Rules:
        - Case 1: None is valid (standalone/root asset).
        - Case 2: Self-parenting is prohibited (asset_id == proposed_parent_id).
        - Case 3: Parent must exist in the caller's organization.
        - Case 4: Circular hierarchy is prohibited (parent cannot already be a descendant).
        - Case 5: Asset Level is independent; any level combination is permitted.
        - Case 6: Multiple children per parent are permitted.
        - Case 7: Physical location is completely independent.
        """
        # Case 1: Standalone / Root asset
        if proposed_parent_id is None:
            return

        # Case 2: Self-parenting
        if proposed_parent_id == asset_id:
            raise SelfParentingError("An asset cannot be its own parent.")

        # Case 3: Missing parent in organization
        parent = await self.repo.get_asset(organization_id, proposed_parent_id)
        if parent is None:
            raise ParentAssetNotFoundError(
                f"Proposed parent asset '{proposed_parent_id}' was not found in the organization."
            )
        if parent.archived_at is not None:
            raise ParentAssetArchivedError(
                f"Proposed parent asset '{proposed_parent_id}' is archived and cannot be assigned."
            )

        # Case 4: Circular hierarchy detection
        # If the proposed parent is already in the descendant subtree of asset_id,
        # making asset_id a child of proposed_parent_id would create an infinite cycle.
        is_cycle = await self.repo.is_descendant(
            organization_id=organization_id,
            candidate_descendant_id=proposed_parent_id,
            ancestor_asset_id=asset_id,
        )
        if is_cycle:
            raise CircularHierarchyError(
                f"Cannot set asset '{proposed_parent_id}' as parent: "
                f"it is already a descendant of asset '{asset_id}'."
            )

    async def get_parent_ancestry(
        self, organization_id: UUID, asset_id: UUID
    ) -> list[AssetHierarchyNode]:
        """Retrieve full parent ancestry from immediate parent to root."""
        asset = await self.repo.get_asset(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        return await self.repo.get_parent_ancestry(organization_id, asset_id)

    async def get_descendant_subtree(
        self, organization_id: UUID, asset_id: UUID
    ) -> list[AssetHierarchyNode]:
        """Retrieve complete descendant subtree for an asset."""
        asset = await self.repo.get_asset(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        return await self.repo.get_descendant_subtree(organization_id, asset_id)

    async def get_direct_parent(self, organization_id: UUID, asset_id: UUID) -> Asset | None:
        """Retrieve the direct parent asset if one exists."""
        asset = await self.repo.get_asset(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        if asset.parent_asset_id is None:
            return None
        return await self.repo.get_asset(organization_id, asset.parent_asset_id)

    async def get_direct_children(self, organization_id: UUID, asset_id: UUID) -> list[Asset]:
        """Retrieve direct children of an asset."""
        asset = await self.repo.get_asset(organization_id, asset_id)
        if asset is None:
            raise AssetNotFoundError(f"Asset '{asset_id}' was not found.")
        return await self.repo.get_direct_children(organization_id, asset_id)
