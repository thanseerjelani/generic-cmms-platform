"""Unit and handler tests for Document Management module (no live DB required)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest

from app.core.exceptions import ValidationError
from app.modules.documents.router import (
    _parse_optional_uuid,
    _parse_tags,
    _parse_titles_json,
    _parse_uuid_list,
    get_documents_summary,
    list_documents,
    upload_documents_bulk,
)
from app.modules.documents.schemas import DocumentAssetRef, DocumentOut, DocumentSummaryOut
from app.modules.documents.service import (
    MAX_DOCUMENT_FILE_SIZE_BYTES,
    DocumentService,
    derive_default_title,
    detect_document_type,
)


def _run_coro(coro):
    """Drive a non-I/O coroutine to completion without creating OS event-loop sockets."""
    try:
        coro.send(None)
    except StopIteration as exc:
        return exc.value
    raise AssertionError("Coroutine unexpectedly yielded to an event loop")


class TestDocumentTypeDetectionAndValidation:
    @pytest.mark.parametrize(
        ("filename", "expected"),
        [
            ("manual.pdf", "PDF"),
            ("MANUAL.PDF", "PDF"),
            ("data.csv", "CSV"),
            ("Inspection_Report.docx", "WORD"),
            ("config.json", "JSON"),
            ("notes.txt", "TXT"),
            ("handbook.epub", "EPUB"),
            ("photo.jpeg", "JPEG"),
            ("photo.jpg", "JPG"),
            ("diagram.png", "PNG"),
            ("template.xlsx", "XLSX"),
            ("legacy.xls", "XLS"),
        ],
    )
    def test_detect_document_type_supported(self, filename: str, expected: str) -> None:
        assert detect_document_type(filename) == expected

    @pytest.mark.parametrize("filename", ["script.exe", "archive.zip", "doc.doc", "noextension"])
    def test_detect_document_type_rejects_unsupported(self, filename: str) -> None:
        with pytest.raises(ValidationError, match="Unsupported file type"):
            detect_document_type(filename)

    def test_derive_default_title(self) -> None:
        assert derive_default_title("10601831_OP10_1_v1.0.pdf") == "10601831_OP10_1_v1.0"
        assert derive_default_title("sample_document_bulk_manage_template.xlsx") == (
            "sample_document_bulk_manage_template"
        )

    def test_validate_file_payload_rejects_empty_and_oversized(self, mock_db: MagicMock) -> None:
        service = DocumentService(mock_db)
        with pytest.raises(ValidationError, match="empty"):
            service._validate_file_payload("empty.pdf", b"")

        with pytest.raises(ValidationError, match="50 MB"):
            service._validate_file_payload("huge.pdf", b"a" * (MAX_DOCUMENT_FILE_SIZE_BYTES + 1))

        assert service._validate_file_payload("ok.pdf", b"%PDF-1.4") == "PDF"


class TestRouterParsingHelpers:
    def test_parse_tags(self) -> None:
        assert _parse_tags("safety, sop ,  iso9001 ") == ["safety", "sop", "iso9001"]
        assert _parse_tags("   ") is None
        assert _parse_tags(None) is None

    def test_parse_uuid_list_csv_and_json(self) -> None:
        id1, id2 = uuid4(), uuid4()
        assert _parse_uuid_list(f"{id1}, {id2}", "related_asset_ids") == [id1, id2]
        assert _parse_uuid_list(json.dumps([str(id1), str(id2)]), "related_asset_ids") == [
            id1,
            id2,
        ]
        assert _parse_uuid_list("", "related_asset_ids") is None

        with pytest.raises(ValidationError, match="Invalid UUID"):
            _parse_uuid_list("not-a-uuid", "related_asset_ids")

    def test_parse_optional_uuid(self) -> None:
        uid = uuid4()
        assert _parse_optional_uuid(str(uid), "assigned_user_id") == uid
        assert _parse_optional_uuid("", "assigned_user_id") is None
        with pytest.raises(ValidationError, match="Invalid UUID"):
            _parse_optional_uuid("bad", "assigned_user_id")

    def test_parse_titles_json(self) -> None:
        assert _parse_titles_json(json.dumps(["Doc A", "Doc B"]), 2) == ["Doc A", "Doc B"]
        assert _parse_titles_json(None, 2) == []
        with pytest.raises(ValidationError, match="must match"):
            _parse_titles_json(json.dumps(["Only One"]), 2)


class TestDocumentRouterHandlers:
    def test_summary_handler_returns_metrics(self, mock_db: MagicMock) -> None:
        org_id = uuid4()
        user = SimpleNamespace(id=uuid4(), organization_id=org_id, full_name="Suzi")
        expected = DocumentSummaryOut(
            total_documents=4,
            asset_specific_count=1,
            team_specific_count=1,
            vendor_specific_count=0,
            total_storage_bytes=209715,
        )

        with (
            patch.object(DocumentService, "get_summary", new=AsyncMock(return_value=expected)),
            patch.object(
                DocumentService, "assigned_only_user_id", new=AsyncMock(return_value=None)
            ),
        ):
            result = _run_coro(get_documents_summary(db=mock_db, current_user=user))  # type: ignore[arg-type]

        assert result.total_documents == 4
        assert result.asset_specific_count == 1
        assert result.team_specific_count == 1
        assert result.vendor_specific_count == 0
        assert result.total_storage_bytes == 209715

    def test_bulk_upload_handler_creates_multiple_documents(self, mock_db: MagicMock) -> None:
        org_id = uuid4()
        user_id = uuid4()
        asset_id = uuid4()
        assigned_id = uuid4()
        user = SimpleNamespace(id=user_id, organization_id=org_id, full_name="Suzi")

        now = datetime.now(timezone.utc)
        doc1 = DocumentOut(
            id=uuid4(),
            organization_id=org_id,
            file_object_id=uuid4(),
            title="OP10 Spec",
            description="Operation specs",
            category="GENERAL",
            document_type="PDF",
            tags=["sop", "line1"],
            uploaded_by=user_id,
            uploaded_by_name="Suzi",
            assigned_user_id=assigned_id,
            assigned_user_name="Suzi",
            vendor_id=None,
            related_assets=[DocumentAssetRef(id=asset_id, asset_code="AST-001", name="Micron")],
            created_at=now,
            updated_at=now,
            file_name="op10.pdf",
            content_type="application/pdf",
            file_size_bytes=128,
        )
        doc2 = DocumentOut(
            id=uuid4(),
            organization_id=org_id,
            file_object_id=uuid4(),
            title="Inspection Sheet",
            description="Operation specs",
            category="GENERAL",
            document_type="XLSX",
            tags=["sop", "line1"],
            uploaded_by=user_id,
            uploaded_by_name="Suzi",
            assigned_user_id=assigned_id,
            assigned_user_name="Suzi",
            vendor_id=None,
            related_assets=[DocumentAssetRef(id=asset_id, asset_code="AST-001", name="Micron")],
            created_at=now,
            updated_at=now,
            file_name="inspection.xlsx",
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            file_size_bytes=256,
        )

        f1 = SimpleNamespace(
            filename="op10.pdf",
            content_type="application/pdf",
            read=AsyncMock(return_value=b"%PDF-1.4 sample"),
        )
        f2 = SimpleNamespace(
            filename="inspection.xlsx",
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            read=AsyncMock(return_value=b"PK\x03\x04 sample"),
        )

        mock_bulk = AsyncMock(return_value=[MagicMock(), MagicMock()])
        mock_to_out = MagicMock(side_effect=[doc1, doc2])

        with (
            patch.object(DocumentService, "upload_documents_bulk", new=mock_bulk),
            patch.object(DocumentService, "to_document_out", new=mock_to_out),
        ):
            payload = _run_coro(
                upload_documents_bulk(
                    db=mock_db,
                    current_user=user,  # type: ignore[arg-type]
                    files=[f1, f2],
                    titles=json.dumps(["OP10 Spec", "Inspection Sheet"]),
                    description="Operation specs",
                    category="GENERAL",
                    tags="sop, line1",
                    related_asset_ids=str(asset_id),
                    assigned_user_id=str(assigned_id),
                    vendor_id=None,
                )
            )

        assert len(payload) == 2
        assert payload[0].document_type == "PDF"
        assert payload[1].document_type == "XLSX"
        assert payload[0].related_assets[0].name == "Micron"
        assert mock_bulk.await_count == 1
        call_kwargs = mock_bulk.await_args.kwargs
        assert len(call_kwargs["files_payload"]) == 2
        assert call_kwargs["related_asset_ids"] == [asset_id]
        assert call_kwargs["assigned_user_id"] == assigned_id
        assert call_kwargs["tags"] == ["sop", "line1"]
        mock_db.commit.assert_awaited_once()

    def test_list_documents_handler_forwards_filters(self, mock_db: MagicMock) -> None:
        org_id = uuid4()
        asset_id = uuid4()
        assigned_id = uuid4()
        user = SimpleNamespace(id=uuid4(), organization_id=org_id, full_name="Suzi")

        mock_list = AsyncMock(return_value=([], 0))
        with (
            patch.object(DocumentService, "list_documents", new=mock_list),
            patch.object(
                DocumentService, "assigned_only_user_id", new=AsyncMock(return_value=None)
            ),
        ):
            res = _run_coro(
                list_documents(
                    db=mock_db,
                    current_user=user,  # type: ignore[arg-type]
                    search="OP10",
                    category=None,
                    document_type="PDF",
                    asset_id=asset_id,
                    assigned_user_id=assigned_id,
                    scope="asset",
                    page=1,
                    page_size=20,
                )
            )

        assert res.total == 0
        assert res.items == []
        mock_list.assert_awaited_once_with(
            organization_id=org_id,
            category=None,
            search="OP10",
            document_type="PDF",
            asset_id=asset_id,
            assigned_user_id=assigned_id,
            scope="asset",
            page=1,
            page_size=20,
        )
