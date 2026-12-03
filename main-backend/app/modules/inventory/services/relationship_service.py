"""Service layer for Material Compatible Assets and Material Documents (Stage I-4)."""

from __future__ import annotations

from uuid import UUID

import structlog
from sqlalchemy.exc import IntegrityError

from app.core.exceptions import ValidationError
from app.modules.assets.enums import AssetStatus
from app.modules.assets.models.asset import Asset
from app.modules.attachments.services.file_service import FileManagementService
from app.modules.inventory.exceptions import (
    CompatibleAssetAlreadyLinkedError,
    CompatibleAssetIneligibleError,
    CompatibleAssetNotFoundError,
    MaterialDocumentAlreadyAttachedError,
    MaterialDocumentNotFoundError,
    MaterialNotFoundError,
)
from app.modules.inventory.models.material_compatible_asset import MaterialCompatibleAsset
from app.modules.inventory.models.material_document import MaterialDocument
from app.modules.inventory.repositories.relationship_repository import (
    MaterialRelationshipRepository,
)
from app.modules.inventory.schemas.relationships import (
    CompatibleAssetLinkRequest,
    MaterialAttachExistingDocumentRequest,
    MaterialCompatibleAssetListResponse,
    MaterialCompatibleAssetOut,
    MaterialDocumentListResponse,
    MaterialDocumentOut,
    ReplaceCompatibleAssetsRequest,
)

logger = structlog.get_logger(__name__)

INELIGIBLE_ASSET_STATUSES: frozenset[str] = frozenset(
    {AssetStatus.INACTIVE.value, AssetStatus.DECOMMISSIONED.value}
)


class MaterialRelationshipService:
    """Orchestrates Compatible Assets and Material Document relationships."""

    def __init__(self, repo: MaterialRelationshipRepository) -> None:
        self.repo = repo
        self.file_service = FileManagementService(repo.session)

    @staticmethod
    def _validate_asset_eligible(asset: Asset) -> None:
        """Enforce Asset relationship policy: block archived, inactive, or decommissioned assets."""
        if asset.archived_at is not None:
            raise CompatibleAssetIneligibleError(
                f"Asset '{asset.asset_code}' is archived and cannot be linked as compatible."
            )
        if asset.status in INELIGIBLE_ASSET_STATUSES:
            raise CompatibleAssetIneligibleError(
                f"Asset '{asset.asset_code}' has status '{asset.status}' and cannot be "
                "linked as compatible."
            )

    @staticmethod
    def _to_compatible_asset_out(link: MaterialCompatibleAsset) -> MaterialCompatibleAssetOut:
        asset = link.asset
        return MaterialCompatibleAssetOut(
            id=link.id,
            material_id=link.material_id,
            asset_id=link.asset_id,
            asset_code=asset.asset_code,
            asset_name=asset.name,
            asset_level=asset.asset_level,
            asset_status=asset.status,
            is_archived=asset.archived_at is not None,
            manufacturer=asset.manufacturer,
            model=asset.model,
            compatibility_note=link.compatibility_note,
            created_by_user_id=link.created_by_user_id,
            created_at=link.created_at,
        )

    @staticmethod
    def _to_document_out(doc: MaterialDocument) -> MaterialDocumentOut:
        file_obj = doc.file_object
        uploader_name = file_obj.uploader.full_name if file_obj.uploader is not None else None
        return MaterialDocumentOut(
            id=doc.id,
            material_id=doc.material_id,
            file_object_id=doc.file_object_id,
            file_name=file_obj.file_name,
            content_type=file_obj.content_type,
            file_size_bytes=file_obj.file_size_bytes,
            checksum_sha256=file_obj.checksum_sha256,
            document_type=doc.document_type,
            caption=doc.caption,
            sort_order=doc.sort_order,
            created_by_user_id=doc.created_by_user_id,
            uploaded_by_user_id=file_obj.uploaded_by_user_id,
            uploaded_by_name=uploader_name,
            created_at=doc.created_at,
        )

    @staticmethod
    def _normalize_document_metadata(
        document_type: str,
        caption: str | None,
        sort_order: int,
    ) -> tuple[str, str | None, int]:
        cleaned_type = document_type.strip()
        if not cleaned_type:
            raise ValidationError("document_type must not be blank.")
        if len(cleaned_type) > 50:
            raise ValidationError("document_type must not exceed 50 characters.")

        cleaned_caption: str | None = None
        if caption is not None:
            stripped = caption.strip()
            if stripped:
                if len(stripped) > 500:
                    raise ValidationError("caption must not exceed 500 characters.")
                cleaned_caption = stripped

        if sort_order < 0:
            raise ValidationError("sort_order must be non-negative.")

        return cleaned_type, cleaned_caption, sort_order

    # =========================================================================
    # Compatible Assets Operations
    # =========================================================================

    async def list_compatible_assets(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> MaterialCompatibleAssetListResponse:
        """List all compatible Assets linked to an org-scoped Material."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        links = await self.repo.list_compatible_assets(organization_id, material_id)
        items = [self._to_compatible_asset_out(link) for link in links]
        return MaterialCompatibleAssetListResponse(items=items, total=len(items))

    async def add_compatible_asset(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
        payload: CompatibleAssetLinkRequest,
    ) -> MaterialCompatibleAssetOut:
        """Link a single eligible, org-scoped Asset as compatible with a Material."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        asset = await self.repo.get_asset_in_org(organization_id, payload.asset_id)
        if asset is None:
            raise CompatibleAssetNotFoundError(
                f"Asset '{payload.asset_id}' was not found in the organization."
            )
        self._validate_asset_eligible(asset)

        existing = await self.repo.get_compatible_asset_link(
            organization_id, material_id, payload.asset_id
        )
        if existing is not None:
            raise CompatibleAssetAlreadyLinkedError(
                f"Asset '{asset.asset_code}' is already linked as compatible with "
                f"material '{material.material_code}'."
            )

        link = MaterialCompatibleAsset(
            organization_id=organization_id,
            material_id=material.id,
            asset_id=asset.id,
            compatibility_note=payload.compatibility_note,
            created_by_user_id=actor_user_id,
        )
        try:
            await self.repo.add_compatible_asset(link)
            await self.repo.record_audit_log(
                event_code="MATERIAL_COMPATIBLE_ASSET_ADDED",
                actor_user_id=actor_user_id,
                target_type="material",
                target_id=material.id,
                metadata={
                    "material_code": material.material_code,
                    "asset_id": str(asset.id),
                    "asset_code": asset.asset_code,
                    "asset_name": asset.name,
                    "compatibility_note": link.compatibility_note,
                },
            )
            await self.repo.session.commit()
            await self.repo.session.refresh(link)
            link.asset = asset
        except IntegrityError as exc:
            await self.repo.session.rollback()
            raise CompatibleAssetAlreadyLinkedError(
                f"Asset '{asset.asset_code}' is already linked as compatible with "
                f"material '{material.material_code}'."
            ) from exc
        except Exception:
            await self.repo.session.rollback()
            raise

        logger.info(
            "Material compatible asset linked",
            material_id=str(material.id),
            asset_id=str(asset.id),
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
        return self._to_compatible_asset_out(link)

    async def remove_compatible_asset(
        self,
        organization_id: UUID,
        material_id: UUID,
        asset_id: UUID,
        actor_user_id: UUID,
    ) -> None:
        """Remove an existing Material-to-Asset compatibility link."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        link = await self.repo.get_compatible_asset_link(organization_id, material_id, asset_id)
        if link is None:
            raise CompatibleAssetNotFoundError(
                f"Asset '{asset_id}' is not linked as compatible with material '{material_id}'."
            )

        asset_code = link.asset.asset_code if link.asset is not None else str(asset_id)
        asset_name = link.asset.name if link.asset is not None else None
        try:
            await self.repo.remove_compatible_asset(link)
            await self.repo.record_audit_log(
                event_code="MATERIAL_COMPATIBLE_ASSET_REMOVED",
                actor_user_id=actor_user_id,
                target_type="material",
                target_id=material.id,
                metadata={
                    "material_code": material.material_code,
                    "asset_id": str(asset_id),
                    "asset_code": asset_code,
                    "asset_name": asset_name,
                },
            )
            await self.repo.session.commit()
        except Exception:
            await self.repo.session.rollback()
            raise

        logger.info(
            "Material compatible asset removed",
            material_id=str(material.id),
            asset_id=str(asset_id),
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )

    async def replace_compatible_assets(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
        payload: ReplaceCompatibleAssetsRequest,
    ) -> MaterialCompatibleAssetListResponse:
        """Atomically replace the full compatible Assets set for a Material."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        existing_links = await self.repo.list_compatible_assets(organization_id, material_id)
        existing_by_asset_id = {link.asset_id: link for link in existing_links}
        requested_by_asset_id = {item.asset_id: item for item in payload.items}

        # Validate every requested asset exists in caller's organization
        requested_ids = list(requested_by_asset_id.keys())
        found_assets = await self.repo.get_assets_in_org(organization_id, requested_ids)
        missing_ids = [aid for aid in requested_ids if aid not in found_assets]
        if missing_ids:
            raise CompatibleAssetNotFoundError(
                f"Asset '{missing_ids[0]}' was not found in the organization."
            )

        # Enforce eligibility on all newly added assets
        added_ids: list[str] = []
        removed_ids: list[str] = []
        updated_ids: list[str] = []

        for asset_id in requested_ids:
            if asset_id not in existing_by_asset_id:
                self._validate_asset_eligible(found_assets[asset_id])

        try:
            # 1. Remove links absent from the new set
            for asset_id, link in existing_by_asset_id.items():
                if asset_id not in requested_by_asset_id:
                    await self.repo.remove_compatible_asset(link)
                    removed_ids.append(str(asset_id))

            # 2. Update retained links or add new links
            for asset_id, item in requested_by_asset_id.items():
                existing_link = existing_by_asset_id.get(asset_id)
                if existing_link is not None:
                    if existing_link.compatibility_note != item.compatibility_note:
                        existing_link.compatibility_note = item.compatibility_note
                        updated_ids.append(str(asset_id))
                else:
                    new_link = MaterialCompatibleAsset(
                        organization_id=organization_id,
                        material_id=material.id,
                        asset_id=asset_id,
                        compatibility_note=item.compatibility_note,
                        created_by_user_id=actor_user_id,
                    )
                    await self.repo.add_compatible_asset(new_link)
                    added_ids.append(str(asset_id))

            await self.repo.record_audit_log(
                event_code="MATERIAL_COMPATIBLE_ASSETS_REPLACED",
                actor_user_id=actor_user_id,
                target_type="material",
                target_id=material.id,
                metadata={
                    "material_code": material.material_code,
                    "added_asset_ids": added_ids,
                    "removed_asset_ids": removed_ids,
                    "updated_asset_ids": updated_ids,
                    "total_count": len(requested_ids),
                },
            )
            await self.repo.session.commit()
        except Exception:
            await self.repo.session.rollback()
            raise

        refreshed = await self.repo.list_compatible_assets(organization_id, material_id)
        items = [self._to_compatible_asset_out(link) for link in refreshed]
        return MaterialCompatibleAssetListResponse(items=items, total=len(items))

    # =========================================================================
    # Material Documents Operations
    # =========================================================================

    async def list_documents(
        self,
        organization_id: UUID,
        material_id: UUID,
    ) -> MaterialDocumentListResponse:
        """List attached documents for an org-scoped Material."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        docs = await self.repo.list_documents(organization_id, material_id)
        items = [self._to_document_out(doc) for doc in docs]
        return MaterialDocumentListResponse(items=items, total=len(items))

    async def upload_document(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
        *,
        file_name: str,
        content_type: str,
        data: bytes,
        document_type: str = "DOCUMENT",
        caption: str | None = None,
        sort_order: int = 0,
    ) -> MaterialDocumentOut:
        """Upload a validated file via FileManagementService and attach it to a Material."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        norm_type, norm_caption, norm_order = self._normalize_document_metadata(
            document_type, caption, sort_order
        )

        try:
            file_obj = await self.file_service.store_file(
                file_name=file_name,
                content_type=content_type,
                data=data,
                uploaded_by_user_id=actor_user_id,
            )

            doc = MaterialDocument(
                organization_id=organization_id,
                material_id=material.id,
                file_object_id=file_obj.id,
                document_type=norm_type,
                caption=norm_caption,
                sort_order=norm_order,
                created_by_user_id=actor_user_id,
            )
            await self.repo.add_document(doc)
            await self.repo.record_audit_log(
                event_code="MATERIAL_DOCUMENT_ATTACHED",
                actor_user_id=actor_user_id,
                target_type="material",
                target_id=material.id,
                metadata={
                    "material_code": material.material_code,
                    "document_id": str(doc.id),
                    "file_object_id": str(file_obj.id),
                    "file_name": file_obj.file_name,
                    "document_type": doc.document_type,
                    "attach_mode": "upload",
                },
            )
            await self.repo.session.commit()
            loaded = await self.repo.get_document(organization_id, material.id, doc.id)
            if loaded is None:
                raise RuntimeError("Failed to reload created material document.")
        except Exception:
            await self.repo.session.rollback()
            raise

        logger.info(
            "Material document uploaded and attached",
            material_id=str(material.id),
            document_id=str(loaded.id),
            file_object_id=str(loaded.file_object_id),
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
        return self._to_document_out(loaded)

    async def attach_existing_document(
        self,
        organization_id: UUID,
        material_id: UUID,
        actor_user_id: UUID,
        payload: MaterialAttachExistingDocumentRequest,
    ) -> MaterialDocumentOut:
        """Attach an existing org-scoped core.file_objects record to a Material."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        locked_file = await self.file_service.lock_file(payload.file_object_id)
        if locked_file is None:
            raise MaterialDocumentNotFoundError("File object not found.")

        if not await self.repo.is_file_accessible_in_org(organization_id, locked_file):
            raise MaterialDocumentNotFoundError("File object not found in organization.")

        existing = await self.repo.get_document_by_file_id(
            organization_id, material.id, payload.file_object_id
        )
        if existing is not None:
            raise MaterialDocumentAlreadyAttachedError(
                f"File '{locked_file.file_name}' is already attached to "
                f"material '{material.material_code}'."
            )

        doc = MaterialDocument(
            organization_id=organization_id,
            material_id=material.id,
            file_object_id=locked_file.id,
            document_type=payload.document_type,
            caption=payload.caption,
            sort_order=payload.sort_order,
            created_by_user_id=actor_user_id,
        )
        try:
            await self.repo.add_document(doc)
            await self.repo.record_audit_log(
                event_code="MATERIAL_DOCUMENT_ATTACHED",
                actor_user_id=actor_user_id,
                target_type="material",
                target_id=material.id,
                metadata={
                    "material_code": material.material_code,
                    "document_id": str(doc.id),
                    "file_object_id": str(locked_file.id),
                    "file_name": locked_file.file_name,
                    "document_type": doc.document_type,
                    "attach_mode": "existing",
                },
            )
            await self.repo.session.commit()
            loaded = await self.repo.get_document(organization_id, material.id, doc.id)
            if loaded is None:
                raise RuntimeError("Failed to reload attached material document.")
        except IntegrityError as exc:
            await self.repo.session.rollback()
            raise MaterialDocumentAlreadyAttachedError(
                f"File '{locked_file.file_name}' is already attached to "
                f"material '{material.material_code}'."
            ) from exc
        except Exception:
            await self.repo.session.rollback()
            raise

        logger.info(
            "Existing file attached to material",
            material_id=str(material.id),
            document_id=str(loaded.id),
            file_object_id=str(loaded.file_object_id),
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
        return self._to_document_out(loaded)

    async def get_document_content(
        self,
        organization_id: UUID,
        material_id: UUID,
        document_id: UUID,
    ) -> tuple[str, str, bytes]:
        """Fetch attached document binary content via FileManagementService."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        doc = await self.repo.get_document(organization_id, material_id, document_id)
        if doc is None:
            raise MaterialDocumentNotFoundError(
                f"Document '{document_id}' was not found for material '{material_id}'."
            )

        file_obj, data = await self.file_service.get_file_content(doc.file_object_id)
        return file_obj.file_name, file_obj.content_type, data

    async def detach_document(
        self,
        organization_id: UUID,
        material_id: UUID,
        document_id: UUID,
        actor_user_id: UUID,
    ) -> None:
        """Detach a document from a Material; purge shared file ONLY if unreferenced elsewhere."""
        material = await self.repo.get_material_in_org(organization_id, material_id)
        if material is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        doc = await self.repo.get_document(organization_id, material_id, document_id)
        if doc is None:
            raise MaterialDocumentNotFoundError(
                f"Document '{document_id}' was not found for material '{material_id}'."
            )

        file_id = doc.file_object_id
        doc_type = doc.document_type

        try:
            # 1. Serialize competing file lifecycle operations with FOR UPDATE
            locked_file = await self.file_service.lock_file(file_id)
            file_name = locked_file.file_name if locked_file is not None else "unknown"

            # 2. Remove Material-to-file association
            await self.repo.remove_document(doc)

            # 3. Check whether ANY module (Assets, Locations, other Materials) still references it
            still_referenced = await self.file_service.is_file_referenced(file_id)

            # 4. Record Material-level detachment audit log
            await self.repo.record_audit_log(
                event_code="MATERIAL_DOCUMENT_DETACHED",
                actor_user_id=actor_user_id,
                target_type="material",
                target_id=material.id,
                metadata={
                    "material_code": material.material_code,
                    "document_id": str(document_id),
                    "file_object_id": str(file_id),
                    "file_name": file_name,
                    "document_type": doc_type,
                    "file_purged": not still_referenced,
                },
            )

            # 5. Purge underlying shared file object ONLY when zero references remain
            if not still_referenced and locked_file is not None:
                await self.file_service.delete_file(file_id, actor_user_id=actor_user_id)

            await self.repo.session.commit()
        except Exception:
            await self.repo.session.rollback()
            raise

        logger.info(
            "Material document detached",
            material_id=str(material.id),
            document_id=str(document_id),
            file_object_id=str(file_id),
            file_purged=not still_referenced,
            organization_id=str(organization_id),
            actor_user_id=str(actor_user_id),
        )
