"""Unit tests for file magic bytes and MIME validation."""

from __future__ import annotations

import io
import zipfile

import pytest

from app.core.exceptions import ValidationError
from app.modules.attachments.utils.magic_bytes import (
    DEFAULT_MAX_FILE_SIZE_BYTES,
    validate_file_content,
)


def _create_mock_docx(*, has_vba: bool = False) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types></Types>')
        zf.writestr("word/document.xml", "<w:document></w:document>")
        if has_vba:
            zf.writestr("word/vbaProject.bin", b"VBA_MACRO_PAYLOAD")
    return buf.getvalue()


def _create_mock_xlsx(*, has_vba: bool = False) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types></Types>')
        zf.writestr("xl/workbook.xml", "<workbook></workbook>")
        if has_vba:
            zf.writestr("xl/vbaProject.bin", b"VBA_MACRO_PAYLOAD")
    return buf.getvalue()


VALID_PDF = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
VALID_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00\x01"
    b"\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)
VALID_JPG = (
    b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x01\x00`\x00`\x00\x00"
    b"\xff\xdb\x00C\x00\xff\xc0\x00\x0b\x08\x00\x01\x00\x01\x01\x01\x11\x00"
    b"\xff\xda\x00\x08\x01\x01\x00\x00?\x00\xbf\x00\xff\xd9"
)


def test_validate_valid_pdf() -> None:
    ext, mime = validate_file_content("document.pdf", "application/pdf", VALID_PDF)
    assert mime == "application/pdf"
    assert ext == ".pdf"


def test_validate_valid_png() -> None:
    ext, mime = validate_file_content("image.png", "image/png", VALID_PNG)
    assert mime == "image/png"
    assert ext == ".png"


def test_validate_valid_jpg() -> None:
    ext, mime = validate_file_content("photo.jpg", "image/jpeg", VALID_JPG)
    assert mime == "image/jpeg"
    assert ext == ".jpg"

    ext_jpeg, mime_jpeg = validate_file_content("photo.jpeg", "image/jpeg", VALID_JPG)
    assert mime_jpeg == "image/jpeg"
    assert ext_jpeg == ".jpeg"


def test_validate_valid_docx() -> None:
    content = _create_mock_docx()
    ext, mime = validate_file_content(
        "report.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        content,
    )
    assert mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert ext == ".docx"


def test_validate_valid_xlsx() -> None:
    content = _create_mock_xlsx()
    ext, mime = validate_file_content(
        "spreadsheet.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content,
    )
    assert mime == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    assert ext == ".xlsx"


def test_reject_empty_file() -> None:
    with pytest.raises(ValidationError, match="empty"):
        validate_file_content("empty.pdf", "application/pdf", b"")


def test_reject_oversized_file() -> None:
    oversized = b"0" * (DEFAULT_MAX_FILE_SIZE_BYTES + 1)
    with pytest.raises(ValidationError, match="exceeds the maximum limit"):
        validate_file_content("large.pdf", "application/pdf", oversized)


def test_reject_unsupported_extension() -> None:
    with pytest.raises(ValidationError, match="is not permitted"):
        validate_file_content("script.sh", "text/plain", b"echo hello")


def test_reject_unsupported_mime() -> None:
    with pytest.raises(ValidationError, match="does not match file extension"):
        validate_file_content("test.pdf", "text/html", VALID_PDF)


def test_reject_mismatched_mime_and_extension() -> None:
    with pytest.raises(ValidationError, match="does not match file extension"):
        validate_file_content("test.pdf", "image/png", VALID_PDF)


def test_reject_spoofed_pdf_content() -> None:
    fake_pdf = b"NOT_A_REAL_PDF_HEADER"
    with pytest.raises(ValidationError, match="Invalid file signature"):
        validate_file_content("test.pdf", "application/pdf", fake_pdf)


def test_reject_executable_pe_header() -> None:
    fake_exe = b"MZ\x90\x00" + b"\x00" * 50
    with pytest.raises(ValidationError, match="Executable files"):
        validate_file_content("test.png", "image/png", fake_exe)


def test_reject_docx_with_vba_macros() -> None:
    macro_docx = _create_mock_docx(has_vba=True)
    with pytest.raises(ValidationError, match="Macro-enabled Word documents"):
        validate_file_content(
            "dangerous.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            macro_docx,
        )


def test_reject_xlsx_with_vba_macros() -> None:
    macro_xlsx = _create_mock_xlsx(has_vba=True)
    with pytest.raises(ValidationError, match="Macro-enabled Excel workbooks"):
        validate_file_content(
            "dangerous.xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            macro_xlsx,
        )


def test_reject_macro_extensions_explicitly() -> None:
    with pytest.raises(ValidationError, match="is not permitted"):
        validate_file_content(
            "doc.docm",
            "application/vnd.ms-word.document.macroEnabled.12",
            b"data",
        )

    with pytest.raises(ValidationError, match="is not permitted"):
        validate_file_content(
            "sheet.xlsm",
            "application/vnd.ms-excel.sheet.macroEnabled.12",
            b"data",
        )
