"""Stage 5.1 — Core Work Order Execution Persistence & BYTEA Storage Foundation Tests."""

from __future__ import annotations

import hashlib
import io
import json
import zipfile
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.modules.attachments.models.file_object import FileContent, FileObject
from app.modules.attachments.utils.magic_bytes import validate_file_content
from app.modules.work_orders.enums import CheckpointResponseStatus, WorkOrderEvidenceType
from app.modules.work_orders.models import (
    WorkOrder,
    WorkOrderCheckpointResponse,
)
from app.modules.work_orders.repositories.execution_repository import WorkOrderExecutionRepository
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_work_orders_phase4 import (
    _make_pm_command_envelope,
    _seed_wo_core_fixture,
)


def _make_minimal_docx() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "<w:document/>")
    return buf.getvalue()


def _make_minimal_xlsx() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("xl/workbook.xml", "<workbook/>")
    return buf.getvalue()


def _make_minimal_mp4() -> bytes:
    return b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"


def _make_minimal_mov() -> bytes:
    return b"\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00qt  "


def _make_minimal_webm() -> bytes:
    return b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\xf7\x81\x01\x42\x82\x84webm"


def test_magic_bytes_validation_photo_document_and_video() -> None:
    """Verify valid signatures, mismatches, malformed binaries, and size limits."""
    # Valid PNG
    ext, mime = validate_file_content("photo.png", "image/png", b"\x89PNG\r\n\x1a\n\x00\x00")
    assert (ext, mime) == (".png", "image/png")

    # Valid JPEG
    ext, mime = validate_file_content("photo.jpg", "image/jpeg", b"\xff\xd8\xff\xe0")
    assert (ext, mime) == (".jpg", "image/jpeg")

    # Valid PDF
    ext, mime = validate_file_content("manual.pdf", "application/pdf", b"%PDF-1.7\n")
    assert (ext, mime) == (".pdf", "application/pdf")

    # Valid DOCX & XLSX
    ext, _ = validate_file_content(
        "proc.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        _make_minimal_docx(),
    )
    assert ext == ".docx"
    ext, _ = validate_file_content(
        "log.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        _make_minimal_xlsx(),
    )
    assert ext == ".xlsx"

    # Valid MP4, MOV, WebM
    assert validate_file_content("clip.mp4", "video/mp4", _make_minimal_mp4()) == (
        ".mp4",
        "video/mp4",
    )
    assert validate_file_content("clip.mov", "video/quicktime", _make_minimal_mov()) == (
        ".mov",
        "video/quicktime",
    )
    assert validate_file_content("clip.webm", "video/webm", _make_minimal_webm()) == (
        ".webm",
        "video/webm",
    )

    # Extension / signature mismatch
    with pytest.raises(ValidationError):
        validate_file_content("fake.mp4", "video/mp4", b"\x89PNG\r\n\x1a\n")

    with pytest.raises(ValidationError):
        validate_file_content("fake.webm", "video/webm", b"not-ebml-data")

    # Unsupported format
    with pytest.raises(ValidationError):
        validate_file_content("script.sh", "text/plain", b"#!/bin/sh\necho hi")

    # Oversized (> 20 MB)
    with pytest.raises(ValidationError):
        validate_file_content(
            "huge.mp4",
            "video/mp4",
            _make_minimal_mp4(),
            max_size_bytes=10,
        )


@pytest.mark.anyio
async def test_execution_response_and_bytea_evidence_persistence(clean_db: None) -> None:
    """Verify response persistence, unique identity, optimistic version, and BYTEA evidence."""
    fx = await _seed_wo_core_fixture()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    env = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s51:{uuid4().hex}",
    )
    assert (
        await consumer.process_raw_message(
            json.dumps(env).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    async with sf() as session:
        wo = (
            await session.execute(
                select(WorkOrder).options(selectinload(WorkOrder.checklist))
            )
        ).scalar_one()
        assert wo.checklist is not None
        cp_rule = wo.checklist.checkpoint_rules_snapshot[0]
        tpl_id = UUID(cp_rule["checklist_template_id"])
        ver_id = UUID(cp_rule["checklist_template_version_id"])
        cp_id = UUID(cp_rule["template_checkpoint_id"])
        repo = WorkOrderExecutionRepository(session)

        # 1. Empty DRAFT persistence
        draft = await repo.upsert_response(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_checklist_id=wo.checklist.id,
            occurrence_checkpoint_rule_id=None,
            checklist_template_id=tpl_id,
            checklist_template_version_id=ver_id,
            template_checkpoint_id=cp_id,
            checkpoint_code_snapshot=cp_rule["checkpoint_code"],
            response_type_snapshot="NUMERIC",
            status=CheckpointResponseStatus.DRAFT,
            responded_by_user_id=fx["tech_id"],
        )
        assert draft.version == 1
        assert draft.numeric_value is None

        # 2. Upsert updates value & increments optimistic version
        updated = await repo.upsert_response(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_checklist_id=wo.checklist.id,
            occurrence_checkpoint_rule_id=None,
            checklist_template_id=tpl_id,
            checklist_template_version_id=ver_id,
            template_checkpoint_id=cp_id,
            checkpoint_code_snapshot=cp_rule["checkpoint_code"],
            response_type_snapshot="NUMERIC",
            numeric_value=Decimal("42.125000"),
            remarks="Within tolerance",
            status=CheckpointResponseStatus.SUBMITTED,
            responded_by_user_id=fx["tech_id"],
        )
        assert updated.id == draft.id
        assert updated.version == 2
        assert updated.numeric_value == Decimal("42.125000")
        assert updated.remarks == "Within tolerance"

        # 3. Duplicate checkpoint row rejected by DB unique constraint
        dup = WorkOrderCheckpointResponse(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_checklist_id=wo.checklist.id,
            checklist_template_id=tpl_id,
            checklist_template_version_id=ver_id,
            template_checkpoint_id=cp_id,
            checkpoint_code_snapshot=cp_rule["checkpoint_code"],
            response_type_snapshot="NUMERIC",
        )
        session.add(dup)
        with pytest.raises(IntegrityError):
            await session.flush()
        await session.rollback()

    # 4. Store multiple evidence items (Photo + Video) via FileManagementService
    async with sf() as session:
        wo = (
            await session.execute(
                select(WorkOrder).options(selectinload(WorkOrder.checklist))
            )
        ).scalar_one()
        repo = WorkOrderExecutionRepository(session)
        mp4_bytes = _make_minimal_mp4()
        png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"

        ev1 = await repo.store_and_attach_evidence(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_checklist_id=wo.checklist.id,
            checklist_template_version_id=ver_id,
            template_checkpoint_id=cp_id,
            occurrence_checkpoint_rule_id=None,
            evidence_type=WorkOrderEvidenceType.PHOTO,
            file_name="gauge.png",
            content_type="image/png",
            data=png_bytes,
            uploaded_by_user_id=fx["tech_id"],
        )
        ev2 = await repo.store_and_attach_evidence(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_checklist_id=wo.checklist.id,
            checklist_template_version_id=ver_id,
            template_checkpoint_id=cp_id,
            occurrence_checkpoint_rule_id=None,
            evidence_type=WorkOrderEvidenceType.VIDEO,
            file_name="motor_run.mp4",
            content_type="video/mp4",
            data=mp4_bytes,
            uploaded_by_user_id=fx["tech_id"],
        )
        await session.commit()

        # Verify FileObject + FileContent BYTEA separation & SHA-256
        fo = (
            await session.execute(select(FileObject).where(FileObject.id == ev2.file_object_id))
        ).scalar_one()
        fc = (
            await session.execute(
                select(FileContent).where(FileContent.file_object_id == ev2.file_object_id)
            )
        ).scalar_one()
        assert fo.checksum_sha256 == hashlib.sha256(mp4_bytes).hexdigest()
        assert fc.binary_data == mp4_bytes

        # Soft-delete preserves FileObject/FileContent
        await repo.soft_delete_evidence(evidence=ev1, deleted_by_user_id=fx["tech_id"])
        await session.commit()
        active_ev = await repo.list_evidence_for_work_order(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
        )
        assert [e.id for e in active_ev] == [ev2.id]

    await engine.dispose()
