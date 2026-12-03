"""Database repository for File Objects and PostgreSQL BYTEA binary content."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import lazyload

from app.modules.attachments.models.file_object import FileContent, FileObject
from app.modules.identity.models import AuditLog


class FileRepository:
    """Repository handling file metadata and binary BYTEA persistence."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def save_file(
        self,
        file_id: UUID,
        file_name: str,
        content_type: str,
        file_size_bytes: int,
        checksum_sha256: str,
        uploaded_by_user_id: UUID | None,
        binary_data: bytes,
    ) -> FileObject:
        """Persist file metadata and binary content atomically in PostgreSQL."""
        file_obj = FileObject(
            id=file_id,
            file_name=file_name,
            content_type=content_type,
            file_size_bytes=file_size_bytes,
            checksum_sha256=checksum_sha256,
            uploaded_by_user_id=uploaded_by_user_id,
        )
        self.session.add(file_obj)

        content = FileContent(
            file_object_id=file_id,
            binary_data=binary_data,
        )
        self.session.add(content)

        await self.session.flush()
        return file_obj

    async def lock_file_for_update(self, file_id: UUID) -> FileObject | None:
        """Lock file_object row exclusively with FOR UPDATE to serialize lifecycle operations."""
        stmt = (
            select(FileObject)
            .options(lazyload(FileObject.uploader))
            .where(FileObject.id == file_id)
            .with_for_update(of=FileObject)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_metadata(self, file_id: UUID) -> FileObject | None:
        """Retrieve file metadata without loading the binary BYTEA payload."""
        stmt = select(FileObject).where(FileObject.id == file_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_content(self, file_id: UUID) -> bytes | None:
        """Retrieve raw BYTEA binary data for a specific file object."""
        stmt = select(FileContent.binary_data).where(FileContent.file_object_id == file_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def delete_file(self, file_id: UUID) -> bool:
        """Delete file object and cascade deletion to BYTEA contents."""
        stmt = select(FileObject).where(FileObject.id == file_id)
        res = await self.session.execute(stmt)
        obj = res.scalar_one_or_none()
        if obj is not None:
            await self.session.delete(obj)
            await self.session.flush()
            return True
        return False

    async def is_file_referenced(
        self,
        file_object_id: UUID,
        *,
        excluding_asset_attachment_id: UUID | None = None,
        excluding_location_attachment_id: UUID | None = None,
        excluding_material_document_id: UUID | None = None,
        excluding_document_id: UUID | None = None,
    ) -> bool:
        """Check if file_object_id is referenced by Assets, Locations, Documents, or Inventory.

        Uses ``to_regclass`` guards so older/downgraded schemas remain safe during tests.
        """
        # 1. core.asset_attachments
        asset_sql = (
            "SELECT 1 FROM core.asset_attachments WHERE file_object_id = :fid"
            + (" AND id <> :excl" if excluding_asset_attachment_id is not None else "")
            + " LIMIT 1"
        )
        asset_params: dict[str, Any] = {"fid": file_object_id}
        if excluding_asset_attachment_id is not None:
            asset_params["excl"] = excluding_asset_attachment_id
        if (await self.session.execute(text(asset_sql), asset_params)).first() is not None:
            return True

        # 2. core.location_attachments
        loc_sql = (
            "SELECT 1 FROM core.location_attachments WHERE file_object_id = :fid"
            + (" AND id <> :excl" if excluding_location_attachment_id is not None else "")
            + " LIMIT 1"
        )
        loc_params: dict[str, Any] = {"fid": file_object_id}
        if excluding_location_attachment_id is not None:
            loc_params["excl"] = excluding_location_attachment_id
        if (await self.session.execute(text(loc_sql), loc_params)).first() is not None:
            return True

        # 3. core.documents (present once Documents migration 0021 is applied)
        has_core_docs = (
            await self.session.execute(text("SELECT to_regclass('core.documents')"))
        ).scalar_one_or_none()
        if has_core_docs is not None:
            doc_sql = (
                "SELECT 1 FROM core.documents WHERE file_object_id = :fid"
                + (" AND id <> :excl" if excluding_document_id is not None else "")
                + " LIMIT 1"
            )
            doc_params: dict[str, Any] = {"fid": file_object_id}
            if excluding_document_id is not None:
                doc_params["excl"] = excluding_document_id
            if (await self.session.execute(text(doc_sql), doc_params)).first() is not None:
                return True

        # 4. inventory.material_documents (present once Stage I-4 migration 0026 is applied)
        has_mat_docs = (
            await self.session.execute(text("SELECT to_regclass('inventory.material_documents')"))
        ).scalar_one_or_none()
        if has_mat_docs is not None:
            mat_sql = (
                "SELECT 1 FROM inventory.material_documents WHERE file_object_id = :fid"
                + (" AND id <> :excl" if excluding_material_document_id is not None else "")
                + " LIMIT 1"
            )
            mat_params: dict[str, Any] = {"fid": file_object_id}
            if excluding_material_document_id is not None:
                mat_params["excl"] = excluding_material_document_id
            if (await self.session.execute(text(mat_sql), mat_params)).first() is not None:
                return True

        return False

    async def record_audit_log(
        self,
        event_code: str,
        actor_user_id: UUID | None,
        target_type: str = "file_object",
        target_id: UUID | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> AuditLog:
        """Record an audit trail event for file uploads or deletions."""
        log = AuditLog(
            event_code=event_code,
            actor_user_id=actor_user_id,
            target_type=target_type,
            target_id=target_id,
            metadata_=metadata or {},
        )
        self.session.add(log)
        return log

