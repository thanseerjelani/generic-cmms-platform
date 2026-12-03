"""Centralized File Management Service for PostgreSQL BYTEA binary storage.

Handles validation, SHA-256 generation, metadata/binary persistence, retrieval,
audit logging, and cleanup across all MaintOps modules.
"""

from __future__ import annotations

import hashlib
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.modules.attachments.models.file_object import FileObject
from app.modules.attachments.repositories.file_repository import FileRepository
from app.modules.attachments.utils.magic_bytes import validate_file_content

DEFAULT_MAX_FILE_SIZE = 20 * 1024 * 1024  # 20 MB


class FileManagementService:
    """Centralized service managing PostgreSQL BYTEA document and image storage."""

    def __init__(
        self,
        session: AsyncSession,
        max_size_bytes: int = DEFAULT_MAX_FILE_SIZE,
    ) -> None:
        self.session = session
        self.repo = FileRepository(session)
        self.max_size_bytes = max_size_bytes

    async def store_file(
        self,
        file_name: str,
        content_type: str,
        data: bytes,
        uploaded_by_user_id: UUID | None = None,
    ) -> FileObject:
        """Validate, hash, and persist file metadata and binary BYTEA content atomically."""
        # 1. Content and signature verification
        _, verified_mime = validate_file_content(
            file_name=file_name,
            content_type=content_type,
            data=data,
            max_size_bytes=self.max_size_bytes,
        )

        # 2. SHA-256 integrity checksum calculation
        checksum = hashlib.sha256(data).hexdigest()
        file_id = uuid4()
        size_bytes = len(data)

        # 3. Persist metadata and BYTEA content in PostgreSQL
        file_obj = await self.repo.save_file(
            file_id=file_id,
            file_name=file_name.strip(),
            content_type=verified_mime,
            file_size_bytes=size_bytes,
            checksum_sha256=checksum,
            uploaded_by_user_id=uploaded_by_user_id,
            binary_data=data,
        )

        # 4. Audit trail logging
        await self.repo.record_audit_log(
            event_code="DOCUMENT_UPLOADED",
            actor_user_id=uploaded_by_user_id,
            target_type="file_object",
            target_id=file_id,
            metadata={
                "file_name": file_obj.file_name,
                "content_type": file_obj.content_type,
                "file_size_bytes": size_bytes,
                "checksum_sha256": checksum,
            },
        )

        return file_obj

    async def lock_file(self, file_id: UUID) -> FileObject | None:
        """Lock file_object row exclusively to serialize competing lifecycle operations."""
        return await self.repo.lock_file_for_update(file_id)

    async def get_file_metadata(self, file_id: UUID) -> FileObject:
        """Fetch file metadata without loading the binary payload into memory."""
        file_obj = await self.repo.get_metadata(file_id)
        if file_obj is None:
            raise NotFoundError("File not found.")
        return file_obj

    async def get_file_content(self, file_id: UUID) -> tuple[FileObject, bytes]:
        """Fetch metadata and raw binary BYTEA data for download/streaming."""
        file_obj = await self.get_file_metadata(file_id)
        data = await self.repo.get_content(file_id)
        if data is None:
            raise NotFoundError("File binary content not found.")
        return file_obj, data

    async def is_file_referenced(
        self,
        file_id: UUID,
        *,
        excluding_asset_attachment_id: UUID | None = None,
        excluding_location_attachment_id: UUID | None = None,
        excluding_material_document_id: UUID | None = None,
    ) -> bool:
        """Check whether any module still references this shared file object."""
        return await self.repo.is_file_referenced(
            file_id,
            excluding_asset_attachment_id=excluding_asset_attachment_id,
            excluding_location_attachment_id=excluding_location_attachment_id,
            excluding_material_document_id=excluding_material_document_id,
        )

    async def delete_file(self, file_id: UUID, actor_user_id: UUID | None = None) -> None:
        """Delete file object, cascading deletion to PostgreSQL BYTEA content."""
        file_obj = await self.get_file_metadata(file_id)
        audit_meta = {
            "file_name": file_obj.file_name,
            "content_type": file_obj.content_type,
            "file_size_bytes": file_obj.file_size_bytes,
            "checksum_sha256": file_obj.checksum_sha256,
        }

        deleted = await self.repo.delete_file(file_id)
        if not deleted:
            raise NotFoundError("File not found.")

        await self.repo.record_audit_log(
            event_code="DOCUMENT_DELETED",
            actor_user_id=actor_user_id,
            target_type="file_object",
            target_id=file_id,
            metadata=audit_meta,
        )

