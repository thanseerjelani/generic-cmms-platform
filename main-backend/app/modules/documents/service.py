"""Business service for Document Management."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import delete, distinct, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import NotFoundError, ValidationError
from app.modules.access_control.repository import AccessControlRepository
from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_attachment import AssetAttachment
from app.modules.attachments.models.file_object import FileContent, FileObject
from app.modules.attachments.repositories.file_repository import FileRepository
from app.modules.documents.models.document import Document, DocumentAsset
from app.modules.documents.schemas import (
    DocumentAssetRef,
    DocumentCreate,
    DocumentOut,
    DocumentSummaryOut,
    DocumentUpdate,
)
from app.modules.identity.models import User

MAX_DOCUMENT_FILE_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB

ALLOWED_EXTENSION_TO_TYPE: dict[str, str] = {
    ".pdf": "PDF",
    ".csv": "CSV",
    ".docx": "WORD",
    ".json": "JSON",
    ".txt": "TXT",
    ".epub": "EPUB",
    ".jpeg": "JPEG",
    ".jpg": "JPG",
    ".png": "PNG",
    ".xlsx": "XLSX",
    ".xls": "XLS",
}

ALLOWED_TYPES_DESCRIPTION = (
    "PDF, CSV, DOCX, JSON, TXT, EPUB, Photos (JPEG, JPG, PNG), and Excel files (XLSX, XLS)"
)


def detect_document_type(file_name: str) -> str:
    """Validate file extension and return canonical Document Type badge label."""
    ext = Path(file_name).suffix.lower()
    if ext not in ALLOWED_EXTENSION_TO_TYPE:
        raise ValidationError(
            f"Unsupported file type '{ext or 'unknown'}'. "
            f"Only {ALLOWED_TYPES_DESCRIPTION} are allowed."
        )
    return ALLOWED_EXTENSION_TO_TYPE[ext]


def document_type_for_existing_file(file_name: str) -> str:
    """Return a document type for a file that is already stored."""
    return ALLOWED_EXTENSION_TO_TYPE.get(Path(file_name).suffix.lower(), "OTHER")


def derive_default_title(file_name: str) -> str:
    """Derive a clean default title from a filename when none is explicitly supplied."""
    stem = Path(file_name).stem.strip()
    return (stem or file_name.strip() or "Untitled Document")[:255]


def _display_name(user: User | None) -> str | None:
    if user is None:
        return None
    return user.preferred_display_name or user.full_name


class DocumentService:
    """Service for managing documents, multi-file uploads, relations, and summary metrics."""

    _ORG_WIDE_DOCUMENT_ROLES = frozenset({"ADMIN", "MANAGER", "SUPERVISOR"})
    _ORG_WIDE_DOCUMENT_PERMISSIONS = frozenset(
        {"documents.create", "documents.update", "documents.delete"}
    )

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.ac_repo = AccessControlRepository(session)

    async def assigned_only_user_id(self, actor: User) -> UUID | None:
        """Technicians only see documents assigned to them."""
        roles = await self.ac_repo.get_user_roles(actor.id)
        role_codes = {role.code.upper() for role in roles}
        if role_codes & self._ORG_WIDE_DOCUMENT_ROLES:
            return None
        perms = await self.ac_repo.get_effective_permissions(actor.id)
        if perms & self._ORG_WIDE_DOCUMENT_PERMISSIONS:
            return None
        return actor.id

    def _assert_assigned_visible(
        self, document: Document, assigned_only_user_id: UUID | None
    ) -> None:
        if assigned_only_user_id is None:
            return
        if document.assigned_user_id != assigned_only_user_id:
            raise NotFoundError(f"Document with ID {document.id} not found")

    def _validate_file_payload(self, file_name: str, file_data: bytes) -> str:
        """Validate file non-emptiness, size limit, and allowed extension."""
        if not file_data:
            raise ValidationError(f"File '{file_name}' is empty.")
        if len(file_data) > MAX_DOCUMENT_FILE_SIZE_BYTES:
            raise ValidationError(
                f"File '{file_name}' exceeds the maximum allowed size of 50 MB."
            )
        return detect_document_type(file_name)

    async def _validate_related_assets(
        self,
        organization_id: UUID,
        asset_ids: list[UUID] | None,
    ) -> list[UUID]:
        """Deduplicate and verify all related asset IDs belong to the organization."""
        if not asset_ids:
            return []
        unique_ids = list(dict.fromkeys(asset_ids))
        stmt = select(Asset.id).where(
            Asset.id.in_(unique_ids),
            Asset.organization_id == organization_id,
        )
        result = await self.session.execute(stmt)
        found_ids = set(result.scalars().all())
        if len(found_ids) != len(unique_ids):
            raise ValidationError(
                "One or more selected assets were not found in this organization."
            )
        return unique_ids

    async def _validate_assigned_user(
        self,
        organization_id: UUID,
        assigned_user_id: UUID | None,
    ) -> UUID | None:
        """Verify assigned team member belongs to the organization."""
        if assigned_user_id is None:
            return None
        stmt = select(User.id).where(
            User.id == assigned_user_id,
            User.organization_id == organization_id,
        )
        result = await self.session.execute(stmt)
        if result.scalar_one_or_none() is None:
            raise ValidationError("Selected team member was not found in this organization.")
        return assigned_user_id

    async def _load_document_with_relations(
        self,
        document_id: UUID,
        organization_id: UUID,
    ) -> Document | None:
        stmt = (
            select(Document)
            .options(
                selectinload(Document.file_object),
                selectinload(Document.uploader),
                selectinload(Document.assigned_user),
                selectinload(Document.vendor),
                selectinload(Document.document_assets).selectinload(DocumentAsset.asset),
            )
            .where(
                Document.id == document_id,
                Document.organization_id == organization_id,
            )
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def upload_document(
        self,
        organization_id: UUID,
        user_id: UUID | None,
        file_name: str,
        content_type: str,
        file_data: bytes,
        metadata: DocumentCreate,
    ) -> Document:
        """Upload a single document with file content stored as BLOB and optional relations."""
        detected_type = self._validate_file_payload(file_name, file_data)
        validated_asset_ids = await self._validate_related_assets(
            organization_id, metadata.related_asset_ids
        )
        validated_assigned_user_id = await self._validate_assigned_user(
            organization_id, metadata.assigned_user_id
        )

        checksum = hashlib.sha256(file_data).hexdigest()

        file_object = FileObject(
            id=uuid4(),
            file_name=file_name,
            content_type=content_type,
            file_size_bytes=len(file_data),
            checksum_sha256=checksum,
            uploaded_by_user_id=user_id,
        )
        self.session.add(file_object)

        file_content = FileContent(
            file_object_id=file_object.id,
            binary_data=file_data,
        )
        self.session.add(file_content)
        await self.session.flush()

        document = Document(
            id=uuid4(),
            organization_id=organization_id,
            file_object_id=file_object.id,
            title=metadata.title.strip(),
            description=metadata.description.strip() if metadata.description else None,
            category=metadata.category or "GENERAL",
            document_type=detected_type,
            tags=self._serialize_tags(metadata.tags),
            uploaded_by=user_id,
            assigned_user_id=validated_assigned_user_id,
            vendor_id=metadata.vendor_id,
        )
        self.session.add(document)
        await self.session.flush()

        for asset_id in validated_asset_ids:
            self.session.add(DocumentAsset(document_id=document.id, asset_id=asset_id))

        await self.session.flush()

        loaded = await self._load_document_with_relations(document.id, organization_id)
        return loaded if loaded is not None else document

    async def upload_documents_bulk(
        self,
        organization_id: UUID,
        user_id: UUID | None,
        files_payload: list[tuple[str, str, bytes, str]],
        description: str | None = None,
        category: str = "GENERAL",
        tags: list[str] | None = None,
        related_asset_ids: list[UUID] | None = None,
        assigned_user_id: UUID | None = None,
        vendor_id: UUID | None = None,
    ) -> list[Document]:
        """Upload multiple documents atomically sharing metadata and relations."""
        if not files_payload:
            raise ValidationError("At least one file must be provided.")

        # Validate all files & relations up-front before writing any records
        detected_types: list[str] = []
        for file_name, _content_type, file_data, _title in files_payload:
            detected_types.append(self._validate_file_payload(file_name, file_data))

        validated_asset_ids = await self._validate_related_assets(
            organization_id, related_asset_ids
        )
        validated_assigned_user_id = await self._validate_assigned_user(
            organization_id, assigned_user_id
        )

        created_ids: list[UUID] = []
        serialized_tags = self._serialize_tags(tags)
        clean_description = description.strip() if description else None

        for (file_name, content_type, file_data, title), detected_type in zip(
            files_payload, detected_types, strict=True
        ):
            checksum = hashlib.sha256(file_data).hexdigest()

            file_object = FileObject(
                id=uuid4(),
                file_name=file_name,
                content_type=content_type,
                file_size_bytes=len(file_data),
                checksum_sha256=checksum,
                uploaded_by_user_id=user_id,
            )
            self.session.add(file_object)

            file_content = FileContent(
                file_object_id=file_object.id,
                binary_data=file_data,
            )
            self.session.add(file_content)
            await self.session.flush()

            doc_title = title.strip() or derive_default_title(file_name)
            document = Document(
                id=uuid4(),
                organization_id=organization_id,
                file_object_id=file_object.id,
                title=doc_title[:255],
                description=clean_description,
                category=category or "GENERAL",
                document_type=detected_type,
                tags=serialized_tags,
                uploaded_by=user_id,
                assigned_user_id=validated_assigned_user_id,
                vendor_id=vendor_id,
            )
            self.session.add(document)
            await self.session.flush()

            for asset_id in validated_asset_ids:
                self.session.add(DocumentAsset(document_id=document.id, asset_id=asset_id))

            created_ids.append(document.id)

        await self.session.flush()

        stmt = (
            select(Document)
            .options(
                selectinload(Document.file_object),
                selectinload(Document.uploader),
                selectinload(Document.assigned_user),
                selectinload(Document.vendor),
                selectinload(Document.document_assets).selectinload(DocumentAsset.asset),
            )
            .where(Document.id.in_(created_ids))
        )
        result = await self.session.execute(stmt)
        by_id = {doc.id: doc for doc in result.scalars().all()}
        return [by_id[doc_id] for doc_id in created_ids if doc_id in by_id]

    async def get_document(
        self,
        document_id: UUID,
        organization_id: UUID,
        assigned_only_user_id: UUID | None = None,
    ) -> Document:
        """Get a document by ID for an organization."""
        document = await self._load_document_with_relations(document_id, organization_id)
        if document is None:
            raise NotFoundError(f"Document with ID {document_id} not found")
        self._assert_assigned_visible(document, assigned_only_user_id)
        return document

    async def get_document_for_download(
        self,
        document_id: UUID,
        organization_id: UUID,
        assigned_only_user_id: UUID | None = None,
    ) -> Document:
        """Get a document with binary content loaded for download."""
        stmt = (
            select(Document)
            .options(
                selectinload(Document.file_object).selectinload(FileObject.content),
            )
            .where(
                Document.id == document_id,
                Document.organization_id == organization_id,
            )
        )
        result = await self.session.execute(stmt)
        document = result.scalar_one_or_none()
        if document is None:
            raise NotFoundError(f"Document with ID {document_id} not found")
        self._assert_assigned_visible(document, assigned_only_user_id)
        return document

    async def publish_asset_attachment(
        self,
        organization_id: UUID,
        asset_id: UUID,
        file_object: FileObject,
        *,
        category: str | None = None,
        caption: str | None = None,
        uploaded_by: UUID | None = None,
    ) -> Document:
        """Mirror an asset-master upload into the documents catalogue."""
        existing = (
            await self.session.execute(
                select(Document).where(Document.file_object_id == file_object.id)
            )
        ).scalar_one_or_none()
        if existing is None:
            title = (caption or "").strip() or derive_default_title(file_object.file_name)
            existing = Document(
                id=uuid4(),
                organization_id=organization_id,
                file_object_id=file_object.id,
                title=title[:255],
                description=(caption or "").strip() or None,
                category=(category or "GENERAL")[:50],
                document_type=document_type_for_existing_file(file_object.file_name),
                uploaded_by=uploaded_by or file_object.uploaded_by_user_id,
            )
            self.session.add(existing)
            await self.session.flush()

        link = (
            await self.session.execute(
                select(DocumentAsset).where(
                    DocumentAsset.document_id == existing.id,
                    DocumentAsset.asset_id == asset_id,
                )
            )
        ).scalar_one_or_none()
        if link is None:
            self.session.add(DocumentAsset(document_id=existing.id, asset_id=asset_id))
            await self.session.flush()
        return existing

    async def unlink_asset_attachment(
        self,
        asset_id: UUID,
        file_object_id: UUID,
    ) -> None:
        """Drop the related-asset link after the asset no longer holds the file."""
        document = (
            await self.session.execute(
                select(Document).where(Document.file_object_id == file_object_id)
            )
        ).scalar_one_or_none()
        if document is None:
            return
        await self.session.execute(
            delete(DocumentAsset).where(
                DocumentAsset.document_id == document.id,
                DocumentAsset.asset_id == asset_id,
            )
        )

    async def sync_asset_attachments(self, organization_id: UUID) -> None:
        """Publish any asset-master files that are not yet on the documents page."""
        rows = (
            await self.session.execute(
                select(AssetAttachment, FileObject)
                .join(Asset, Asset.id == AssetAttachment.asset_id)
                .join(FileObject, FileObject.id == AssetAttachment.file_object_id)
                .where(Asset.organization_id == organization_id)
            )
        ).all()
        for attachment, file_object in rows:
            await self.publish_asset_attachment(
                organization_id,
                attachment.asset_id,
                file_object,
                category=attachment.category,
                caption=attachment.caption,
                uploaded_by=file_object.uploaded_by_user_id,
            )

    async def get_summary(
        self,
        organization_id: UUID,
        assigned_only_user_id: UUID | None = None,
    ) -> DocumentSummaryOut:
        """Compute database-aggregated KPI counts and storage usage for the organization."""
        await self.sync_asset_attachments(organization_id)
        await self.session.commit()
        totals_where = [Document.organization_id == organization_id]
        if assigned_only_user_id is not None:
            totals_where.append(Document.assigned_user_id == assigned_only_user_id)

        totals_stmt = (
            select(
                func.count(Document.id),
                func.count(Document.assigned_user_id),
                func.count(Document.vendor_id),
                func.coalesce(func.sum(FileObject.file_size_bytes), 0),
            )
            .select_from(Document)
            .join(FileObject, Document.file_object_id == FileObject.id)
            .where(*totals_where)
        )
        totals_row = (await self.session.execute(totals_stmt)).one()

        asset_where = [Document.organization_id == organization_id]
        if assigned_only_user_id is not None:
            asset_where.append(Document.assigned_user_id == assigned_only_user_id)

        asset_specific_stmt = (
            select(func.count(distinct(DocumentAsset.document_id)))
            .select_from(DocumentAsset)
            .join(Document, DocumentAsset.document_id == Document.id)
            .where(*asset_where)
        )
        asset_specific_count = (await self.session.execute(asset_specific_stmt)).scalar_one() or 0

        return DocumentSummaryOut(
            total_documents=int(totals_row[0] or 0),
            asset_specific_count=int(asset_specific_count),
            team_specific_count=int(totals_row[1] or 0),
            vendor_specific_count=int(totals_row[2] or 0),
            total_storage_bytes=int(totals_row[3] or 0),
        )

    async def list_documents(
        self,
        organization_id: UUID,
        category: str | None = None,
        search: str | None = None,
        document_type: str | None = None,
        asset_id: UUID | None = None,
        assigned_user_id: UUID | None = None,
        scope: Literal["asset", "team", "vendor"] | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Document], int]:
        """List documents for an organization with search, filters, and pagination."""
        await self.sync_asset_attachments(organization_id)
        await self.session.commit()
        base_conditions = [Document.organization_id == organization_id]

        if category:
            base_conditions.append(Document.category == category)
        if document_type:
            base_conditions.append(Document.document_type == document_type.upper())
        if assigned_user_id is not None:
            base_conditions.append(Document.assigned_user_id == assigned_user_id)
        if asset_id is not None:
            asset_subq = select(DocumentAsset.document_id).where(
                DocumentAsset.document_id == Document.id,
                DocumentAsset.asset_id == asset_id,
            )
            base_conditions.append(asset_subq.exists())
        if scope == "asset":
            any_asset_subq = select(DocumentAsset.document_id).where(
                DocumentAsset.document_id == Document.id
            )
            base_conditions.append(any_asset_subq.exists())
        elif scope == "team":
            base_conditions.append(Document.assigned_user_id.is_not(None))
        elif scope == "vendor":
            base_conditions.append(Document.vendor_id.is_not(None))

        search_term = search.strip() if search else None
        if search_term:
            pattern = f"%{search_term}%"
            base_conditions.append(
                or_(
                    Document.title.ilike(pattern),
                    Document.description.ilike(pattern),
                    Document.tags.ilike(pattern),
                    FileObject.file_name.ilike(pattern),
                )
            )

        count_stmt = (
            select(func.count(Document.id))
            .select_from(Document)
            .join(FileObject, Document.file_object_id == FileObject.id)
            .where(*base_conditions)
        )
        total = int((await self.session.execute(count_stmt)).scalar_one() or 0)

        stmt = (
            select(Document)
            .join(FileObject, Document.file_object_id == FileObject.id)
            .options(
                selectinload(Document.file_object),
                selectinload(Document.uploader),
                selectinload(Document.assigned_user),
                selectinload(Document.vendor),
                selectinload(Document.document_assets).selectinload(DocumentAsset.asset),
            )
            .where(*base_conditions)
            .order_by(Document.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        result = await self.session.execute(stmt)
        documents = list(result.scalars().all())

        return documents, total

    async def update_document(
        self,
        document_id: UUID,
        organization_id: UUID,
        metadata: DocumentUpdate,
    ) -> Document:
        """Update document metadata and optional asset / team member assignments."""
        document = await self.get_document(document_id, organization_id)

        if metadata.title is not None:
            document.title = metadata.title.strip()
        if metadata.description is not None:
            document.description = metadata.description.strip() or None
        if metadata.category is not None:
            document.category = metadata.category
        if metadata.tags is not None:
            document.tags = self._serialize_tags(metadata.tags)

        if metadata.clear_assigned_user:
            document.assigned_user_id = None
        elif metadata.assigned_user_id is not None:
            document.assigned_user_id = await self._validate_assigned_user(
                organization_id, metadata.assigned_user_id
            )

        if metadata.vendor_id is not None:
            document.vendor_id = metadata.vendor_id

        if metadata.related_asset_ids is not None:
            validated_asset_ids = await self._validate_related_assets(
                organization_id, metadata.related_asset_ids
            )
            await self.session.execute(
                delete(DocumentAsset).where(DocumentAsset.document_id == document.id)
            )
            for asset_id in validated_asset_ids:
                self.session.add(DocumentAsset(document_id=document.id, asset_id=asset_id))

        await self.session.flush()
        loaded = await self._load_document_with_relations(document.id, organization_id)
        return loaded if loaded is not None else document

    async def delete_document(self, document_id: UUID, organization_id: UUID) -> None:
        """Delete a document (cascades to join rows; also cleans up unreferenced FileObject)."""
        document = await self.get_document(document_id, organization_id)
        file_object = document.file_object
        await self.session.delete(document)
        await self.session.flush()
        if file_object is not None:
            still_referenced = await FileRepository(self.session).is_file_referenced(file_object.id)
            if not still_referenced:
                await self.session.delete(file_object)
                await self.session.flush()

    def to_document_out(self, doc: Document) -> DocumentOut:
        """Serialize a loaded Document ORM entity into DocumentOut."""
        related_assets = [
            DocumentAssetRef(
                id=link.asset.id,
                asset_code=link.asset.asset_code,
                name=link.asset.name,
            )
            for link in (doc.document_assets or [])
            if link.asset is not None
        ]
        return DocumentOut(
            id=doc.id,
            organization_id=doc.organization_id,
            file_object_id=doc.file_object_id,
            title=doc.title,
            description=doc.description,
            category=doc.category,
            document_type=doc.document_type,
            tags=self._deserialize_tags(doc.tags),
            uploaded_by=doc.uploaded_by,
            uploaded_by_name=_display_name(doc.uploader),
            assigned_user_id=doc.assigned_user_id,
            assigned_user_name=_display_name(doc.assigned_user),
            vendor_id=doc.vendor_id,
            vendor_name=doc.vendor.name if doc.vendor is not None else None,
            related_assets=related_assets,
            created_at=doc.created_at,
            updated_at=doc.updated_at,
            file_name=doc.file_object.file_name,
            content_type=doc.file_object.content_type,
            file_size_bytes=doc.file_object.file_size_bytes,
        )

    def _serialize_tags(self, tags: list[str] | None) -> str | None:
        """Serialize tags list to JSON string."""
        if tags is None:
            return None
        cleaned = [t.strip() for t in tags if t.strip()]
        return json.dumps(cleaned)

    def _deserialize_tags(self, tags_json: str | None) -> list[str]:
        """Deserialize JSON string to tags list."""
        if tags_json is None:
            return []
        try:
            parsed = json.loads(tags_json)
            if isinstance(parsed, list):
                return [str(item) for item in parsed]
            return []
        except (json.JSONDecodeError, TypeError):
            return []
