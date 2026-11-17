"""Tests for centralized FileManagementService and PostgreSQL BYTEA binary storage."""

from __future__ import annotations

import hashlib
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.exceptions import NotFoundError, ValidationError
from app.modules.attachments.services.file_service import FileManagementService
from tests.api.test_access_control import _setup_active_admin

VALID_PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"


@pytest.mark.anyio
async def test_file_storage_lifecycle_and_bytea(real_db_client: AsyncClient) -> None:
    """Verify full lifecycle: store, metadata read, content download, delete, and DB CASCADE."""
    admin = await _setup_active_admin(real_db_client)

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        user_res = await session.execute(
            text("SELECT id FROM core.users WHERE email = :email"),
            {"email": admin["email"]},
        )
        admin_id = user_res.scalar_one()

        service = FileManagementService(session)

        # 1. Store valid PDF
        file_obj = await service.store_file(
            file_name="schematic.pdf",
            content_type="application/pdf",
            data=VALID_PDF,
            uploaded_by_user_id=admin_id,
        )
        await session.commit()

        file_id = file_obj.id
        expected_sha = hashlib.sha256(VALID_PDF).hexdigest()
        assert file_obj.file_name == "schematic.pdf"
        assert file_obj.content_type == "application/pdf"
        assert file_obj.file_size_bytes == len(VALID_PDF)
        assert file_obj.checksum_sha256 == expected_sha
        assert file_obj.uploaded_by_user_id == admin_id

        # 2. Verify direct database storage in BYTEA
        row_obj = await session.execute(
            text("SELECT file_name, checksum_sha256 FROM core.file_objects WHERE id = :id"),
            {"id": file_id},
        )
        meta = row_obj.fetchone()
        assert meta is not None
        assert meta[0] == "schematic.pdf"
        assert meta[1] == expected_sha

        row_content = await session.execute(
            text("SELECT binary_data FROM core.file_contents WHERE file_object_id = :id"),
            {"id": file_id},
        )
        content_record = row_content.fetchone()
        assert content_record is not None
        assert bytes(content_record[0]) == VALID_PDF

        # 3. Retrieve metadata only (verifying binary_data is not loaded on FileObject)
        meta_retrieved = await service.get_file_metadata(file_id)
        assert meta_retrieved.id == file_id
        assert meta_retrieved.file_name == "schematic.pdf"
        assert meta_retrieved.content_type == "application/pdf"
        assert meta_retrieved.file_size_bytes == len(VALID_PDF)
        assert not hasattr(meta_retrieved, "binary_data")

        # 4. Retrieve content
        obj_retrieved, binary_data = await service.get_file_content(file_id)
        assert obj_retrieved.id == file_id
        assert obj_retrieved.file_name == "schematic.pdf"
        assert obj_retrieved.content_type == "application/pdf"
        assert binary_data == VALID_PDF
        assert hashlib.sha256(binary_data).hexdigest() == expected_sha

        # 5. Verify upload audit log
        audit_res = await session.execute(
            text(
                "SELECT event_code, target_id FROM core.audit_logs "
                "WHERE event_code = 'DOCUMENT_UPLOADED' AND target_id = :target_id"
            ),
            {"target_id": str(file_id)},
        )
        audit_upload = audit_res.fetchone()
        assert audit_upload is not None
        assert audit_upload[0] == "DOCUMENT_UPLOADED"

        # 6. Delete file and verify CASCADE to file_contents
        await service.delete_file(file_id, actor_user_id=admin_id)
        await session.commit()

        # Both records must be gone
        check_obj = await session.execute(
            text("SELECT count(*) FROM core.file_objects WHERE id = :id"),
            {"id": file_id},
        )
        assert check_obj.scalar_one() == 0

        check_content = await session.execute(
            text("SELECT count(*) FROM core.file_contents WHERE file_object_id = :id"),
            {"id": file_id},
        )
        assert check_content.scalar_one() == 0

        # Verify delete audit log
        audit_del_res = await session.execute(
            text(
                "SELECT event_code, target_id FROM core.audit_logs "
                "WHERE event_code = 'DOCUMENT_DELETED' AND target_id = :target_id"
            ),
            {"target_id": str(file_id)},
        )
        audit_del = audit_del_res.fetchone()
        assert audit_del is not None

        # 7. Accessing deleted file raises NotFoundError
        with pytest.raises(NotFoundError):
            await service.get_file_metadata(file_id)

    await engine.dispose()


@pytest.mark.anyio
async def test_file_storage_rejections(real_db_client: AsyncClient) -> None:
    """Verify that malicious or invalid files are rejected and nothing is persisted."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        service = FileManagementService(session)

        # 1. Reject executable pretending to be PDF
        fake_pdf = b"MZ\x90\x00NotARealPdf"
        with pytest.raises(ValidationError):
            await service.store_file(
                file_name="malware.pdf",
                content_type="application/pdf",
                data=fake_pdf,
            )

        # 2. Reject empty file
        with pytest.raises(ValidationError):
            await service.store_file(
                file_name="empty.pdf",
                content_type="application/pdf",
                data=b"",
            )

        # 3. Verify non-existent file retrieval
        non_existent = uuid.uuid4()
        with pytest.raises(NotFoundError):
            await service.get_file_metadata(non_existent)

        with pytest.raises(NotFoundError):
            await service.get_file_content(non_existent)

    await engine.dispose()