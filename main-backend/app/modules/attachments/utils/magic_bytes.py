"""Magic bytes and content signature validator for uploaded files.

Ensures that uploaded documents and images match their declared extension and MIME type,
and strictly rejects executables, scripts, and macro-enabled formats (e.g. .docm, .xlsm).
"""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from app.core.exceptions import ValidationError

ALLOWED_EXTENSIONS = {
    ".pdf",
    ".png",
    ".jpg",
    ".jpeg",
    ".docx",
    ".xlsx",
    ".mp4",
    ".mov",
    ".webm",
}

MIME_TYPE_MAP = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
}

# Signatures for simple binary formats
PDF_MAGIC = b"%PDF"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
JPEG_MAGIC = b"\xff\xd8\xff"
ZIP_MAGIC = b"PK\x03\x04"
EXE_MAGIC = b"MZ"
ELF_MAGIC = b"\x7fELF"
FTYP_MAGIC = b"ftyp"
EBML_MAGIC = b"\x1a\x45\xdf\xa3"


DEFAULT_MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024


def validate_file_content(
    file_name: str,
    content_type: str,
    data: bytes,
    max_size_bytes: int = DEFAULT_MAX_FILE_SIZE_BYTES,
) -> tuple[str, str]:
    """Validate file size, extension, MIME type, and binary magic bytes.

    Returns the normalized (extension, verified_mime_type).
    Raises ValidationError if any check fails.
    """
    if not data or len(data) == 0:
        raise ValidationError("File content is empty.")

    if len(data) > max_size_bytes:
        max_mb = max_size_bytes // (1024 * 1024)
        raise ValidationError(f"File size exceeds the maximum limit of {max_mb} MB.")

    ext = Path(file_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ValidationError(
            f"File extension '{ext}' is not permitted. Allowed extensions are: {allowed}."
        )

    # 1. Immediate rejection of known executable binaries
    if data.startswith(EXE_MAGIC):
        raise ValidationError("Executable files (.exe, .dll) are strictly forbidden.")
    if data.startswith(ELF_MAGIC):
        raise ValidationError("Linux executable binaries are strictly forbidden.")
    if data.startswith(b"#!"):
        raise ValidationError("Script files are strictly forbidden.")

    # 2. Signature verification by declared extension
    if ext == ".pdf":
        if not data.startswith(PDF_MAGIC):
            raise ValidationError(
                "File content does not match PDF format. Invalid file signature."
            )
        verified_mime = "application/pdf"

    elif ext == ".png":
        if not data.startswith(PNG_MAGIC):
            raise ValidationError(
                "File content does not match PNG format. Invalid file signature."
            )
        verified_mime = "image/png"

    elif ext in (".jpg", ".jpeg"):
        if not data.startswith(JPEG_MAGIC):
            raise ValidationError(
                "File content does not match JPEG format. Invalid file signature."
            )
        verified_mime = "image/jpeg"

    elif ext in (".docx", ".xlsx"):
        if not data.startswith(ZIP_MAGIC):
            raise ValidationError(
                f"File content does not match {ext.upper()} format. Invalid ZIP archive signature."
            )

        try:
            with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
                namelist = zf.namelist()

                # OpenXML packages must contain [Content_Types].xml
                if "[Content_Types].xml" not in namelist:
                    raise ValidationError(
                        f"Corrupted or invalid {ext.upper()} archive: missing [Content_Types].xml."
                    )

                if ext == ".docx":
                    # Check for Word document content
                    has_word = any(name.startswith("word/") for name in namelist)
                    if not has_word:
                        raise ValidationError("Invalid DOCX file: missing Word package structure.")

                    # Explicitly reject macro-enabled DOCM package content
                    if "word/vbaProject.bin" in namelist:
                        raise ValidationError(
                            "Macro-enabled Word documents (.docm) are not permitted for security."
                        )
                    verified_mime = (
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    )

                else:  # .xlsx
                    # Check for Excel workbook content
                    has_xl = any(name.startswith("xl/") for name in namelist)
                    if not has_xl:
                        raise ValidationError("Invalid XLSX file: missing Excel package structure.")

                    # Explicitly reject macro-enabled XLSM package content
                    if "xl/vbaProject.bin" in namelist:
                        raise ValidationError(
                            "Macro-enabled Excel workbooks (.xlsm) are not permitted for security."
                        )
                    verified_mime = (
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    )

        except zipfile.BadZipFile as exc:
            raise ValidationError(f"Invalid or corrupted {ext.upper()} zip archive.") from exc

    elif ext in (".mp4", ".mov"):
        if len(data) < 12 or data[4:8] != FTYP_MAGIC:
            raise ValidationError(
                f"File content does not match {ext.upper()} format. "
                "Missing ISO BMFF 'ftyp' signature."
            )
        verified_mime = MIME_TYPE_MAP[ext]

    elif ext == ".webm":
        if not data.startswith(EBML_MAGIC) or b"webm" not in data[:64].lower():
            raise ValidationError(
                "File content does not match WebM format. Invalid EBML/WebM signature."
            )
        verified_mime = "video/webm"

    else:
        raise ValidationError(f"Unsupported file type '{ext}'.")

    # 3. MIME type compatibility check
    expected_mime = MIME_TYPE_MAP[ext]
    norm_content_type = content_type.split(";")[0].strip().lower()
    # Accept standard or octet-stream/generic if magic bytes matched
    if norm_content_type not in (
        expected_mime,
        "application/octet-stream",
        "application/x-zip-compressed",
        "binary/octet-stream",
    ):
        # Specific check for jpeg alternatives
        if ext in (".jpg", ".jpeg") and norm_content_type in ("image/jpg", "image/pjpeg"):
            pass
        else:
            raise ValidationError(
                f"MIME type '{content_type}' does not match file extension '{ext}' "
                f"(expected '{expected_mime}')."
            )

    return ext, verified_mime

