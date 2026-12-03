"""Repository for Material Compatible Assets and Material Documents (Stage I-4)."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_attachment import AssetAttachment
from app.modules.attachments.models.file_object import FileObject
from app.modules.identity.models import AuditLog, User
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.material_compatible_asset import MaterialCompatibleAsset
from app.modules.inventory.models.material_document import MaterialDocument


class MaterialRelationshipRepository:
    """Encapsulates org-scoped persistence for Material compatible assets and documents."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_material_in_org(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> Material | None:
        """Fetch a Material strictly scoped to the caller's organization."""
        stmt = select(Material).where(
            Material.id == material_id,
            Material.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    # ── Compatible Assets ─────────────────────────────────────────────────────

    async def get_asset_in_org(
        self,
        organization_id: UUID,
        asset_id: UUID,
    ) -> Asset | None:
        """Fetch an Asset strictly scoped to the caller's organization."""
        stmt = select(Asset).where(
            Asset.id == asset_id,
            Asset.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_assets_in_org(
        self,
        organization_id: UUID,
        asset_ids: Sequence[UUID],
    ) -> dict[UUID, Asset]:
        """Fetch a batch of organization-scoped Assets keyed by ID."""
        if not asset_ids:
            return {}
        stmt = select(Asset).where(
            Asset.organization_id == organization_id,
            Asset.id.in_(list(asset_ids)),
        )
        res = await self.session.execute(stmt)
        return {asset.id: asset for asset in res.scalars().all()}

    async def list_compatible_assets(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> list[MaterialCompatibleAsset]:
        """List compatible Asset links for a Material within an organization."""
        stmt = (
            select(MaterialCompatibleAsset)
            .join(Material, MaterialCompatibleAsset.material_id == Material.id)
            .options(selectinload(MaterialCompatibleAsset.asset))
            .where(
                Material.organization_id == organization_id,
                MaterialCompatibleAsset.organization_id == organization_id,
                MaterialCompatibleAsset.material_id == material_id,
            )
            .order_by(
                MaterialCompatibleAsset.created_at.asc(),
                MaterialCompatibleAsset.id.asc(),
            )
            .execution_options(populate_existing=True)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_compatible_asset_link(
        self,
        organization_id: UUID,
        material_id: UUID,
        asset_id: UUID,
    ) -> MaterialCompatibleAsset | None:
        """Fetch a specific Material-to-Asset compatibility link within an organization."""
        stmt = (
            select(MaterialCompatibleAsset)
            .options(selectinload(MaterialCompatibleAsset.asset))
            .where(
                MaterialCompatibleAsset.organization_id == organization_id,
                MaterialCompatibleAsset.material_id == material_id,
                MaterialCompatibleAsset.asset_id == asset_id,
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def add_compatible_asset(
        self,
        link: MaterialCompatibleAsset,
    ) -> MaterialCompatibleAsset:
        """Stage a new compatible Asset link and flush."""
        self.session.add(link)
        await self.session.flush()
        return link

    async def remove_compatible_asset(self, link: MaterialCompatibleAsset) -> None:
        """Delete a compatible Asset link and flush."""
        await self.session.delete(link)
        await self.session.flush()

    # ── Material Documents ────────────────────────────────────────────────────

    async def list_documents(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> list[MaterialDocument]:
        """List attached Material documents ordered by sort_order then created_at."""
        stmt = (
            select(MaterialDocument)
            .join(Material, MaterialDocument.material_id == Material.id)
            .options(
                selectinload(MaterialDocument.file_object).selectinload(FileObject.uploader)
            )
            .where(
                Material.organization_id == organization_id,
                MaterialDocument.organization_id == organization_id,
                MaterialDocument.material_id == material_id,
            )
            .order_by(
                MaterialDocument.sort_order.asc(),
                MaterialDocument.created_at.asc(),
                MaterialDocument.id.asc(),
            )
            .execution_options(populate_existing=True)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_document(
        self,
        organization_id: UUID,
        material_id: UUID,
        document_id: UUID,
    ) -> MaterialDocument | None:
        """Fetch a specific org-scoped Material document link."""
        stmt = (
            select(MaterialDocument)
            .options(
                selectinload(MaterialDocument.file_object).selectinload(FileObject.uploader)
            )
            .where(
                MaterialDocument.organization_id == organization_id,
                MaterialDocument.material_id == material_id,
                MaterialDocument.id == document_id,
            )
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_document_by_file_id(
        self,
        organization_id: UUID,
        material_id: UUID,
        file_object_id: UUID,
    ) -> MaterialDocument | None:
        """Look up an existing link between a Material and a specific FileObject."""
        stmt = select(MaterialDocument).where(
            MaterialDocument.organization_id == organization_id,
            MaterialDocument.material_id == material_id,
            MaterialDocument.file_object_id == file_object_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def add_document(self, doc: MaterialDocument) -> MaterialDocument:
        """Stage a MaterialDocument link and flush."""
        self.session.add(doc)
        await self.session.flush()
        return doc

    async def remove_document(self, doc: MaterialDocument) -> None:
        """Remove a MaterialDocument link and flush."""
        await self.session.delete(doc)
        await self.session.flush()

    async def is_file_accessible_in_org(
        self,
        organization_id: UUID,
        file_object: FileObject,
    ) -> bool:
        """Verify that a core.file_objects record belongs to the caller's organization.

        Rules:
        - If uploader exists and belongs to a different organization -> deny.
        - If uploader exists and belongs to this organization -> allow.
        - If uploader is NULL (user removed), allow only if the file is already linked to
          an Asset or Material belonging to this organization.
        """
        if file_object.uploaded_by_user_id is not None:
            uploader_org_stmt = select(User.organization_id).where(
                User.id == file_object.uploaded_by_user_id
            )
            uploader_org_id = (await self.session.execute(uploader_org_stmt)).scalar_one_or_none()
            return uploader_org_id == organization_id

        # Uploader is NULL: confirm an existing org-owned Asset or Material association
        mat_stmt = (
            select(MaterialDocument.id)
            .where(
                MaterialDocument.file_object_id == file_object.id,
                MaterialDocument.organization_id == organization_id,
            )
            .limit(1)
        )
        if (await self.session.execute(mat_stmt)).scalar_one_or_none() is not None:
            return True

        asset_stmt = (
            select(AssetAttachment.id)
            .join(Asset, AssetAttachment.asset_id == Asset.id)
            .where(
                AssetAttachment.file_object_id == file_object.id,
                Asset.organization_id == organization_id,
            )
            .limit(1)
        )
        return (await self.session.execute(asset_stmt)).scalar_one_or_none() is not None

    # ── Audit Logging ─────────────────────────────────────────────────────────

    async def record_audit_log(
        self,
        *,
        event_code: str,
        actor_user_id: UUID | None,
        target_type: str,
        target_id: UUID,
        metadata: dict[str, Any] | None = None,
    ) -> AuditLog:
        """Append an AuditLog record inside the active DB transaction."""
        entry = AuditLog(
            event_code=event_code,
            actor_user_id=actor_user_id,
            target_type=target_type,
            target_id=target_id,
            metadata_=metadata or {},
        )
        self.session.add(entry)
        await self.session.flush()
        return entry
