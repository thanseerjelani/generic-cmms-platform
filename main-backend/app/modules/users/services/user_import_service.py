"""User Bulk Import Service for CSV and XLSX files."""

from __future__ import annotations

import csv
import io
import zipfile
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import openpyxl
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ValidationError
from app.core.validators import EmailNormalizer, validate_e164_phone, validate_name
from app.modules.identity.models import Department, User
from app.modules.users.schemas import UserInviteRequest

MAX_IMPORT_ROWS = 1000
MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_UNCOMPRESSED_ZIP_BYTES = 25 * 1024 * 1024  # 25 MB
MAX_ZIP_ENTRIES = 100

TEMPLATE_COLUMNS: list[tuple[str, str, bool, str]] = [
    ("full_name", "Full Name", True, "Sample User"),
    ("email", "Email", True, "sample.user@example.com"),
    ("employee_id", "Employee ID", False, "EMP-001"),
    ("role_code", "Role Code", True, "TECHNICIAN"),
    ("department_code", "Department Code", False, "MAINT"),
    ("mobile_number", "Mobile Number", False, "+919547812630"),
]

HEADER_SYNONYMS: dict[str, str] = {
    "full name": "full_name",
    "full_name": "full_name",
    "name": "full_name",
    "email": "email",
    "employee id": "employee_id",
    "employee_id": "employee_id",
    "mobile number": "mobile_number",
    "mobile_number": "mobile_number",
    "phone": "mobile_number",
    "role code": "role_code",
    "role_code": "role_code",
    "role": "role_code",
    "department code": "department_code",
    "department_code": "department_code",
    "dept code": "department_code",
    "dept_code": "department_code",
    "department": "department_code",
    "dept": "department_code",
}


class UserImportService:
    """Service for bulk user upload from CSV or XLSX files."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    def generate_template(
        self, format_type: str = "csv", sample: bool = False
    ) -> tuple[bytes, str, str]:
        """Generate blank or sample CSV/XLSX import template."""
        fmt = format_type.strip().lower()
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%d")
        headers = [col[1] for col in TEMPLATE_COLUMNS]

        if fmt == "csv":
            output = io.StringIO()
            output.write("\ufeff")  # UTF-8 BOM
            writer = csv.writer(output, lineterminator="\r\n")
            writer.writerow(headers)
            if sample:
                sample_row = [col[3] for col in TEMPLATE_COLUMNS]
                writer.writerow(sample_row)
            content = output.getvalue().encode("utf-8")
            media_type = "text/csv; charset=utf-8"
            filename = (
                f"maintops_user_import_sample_{timestamp}.csv"
                if sample
                else f"maintops_user_import_template_{timestamp}.csv"
            )
            return content, media_type, filename

        # Excel format (openpyxl)
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "User Import"
        ws.append(headers)

        if sample:
            sample_row = [col[3] for col in TEMPLATE_COLUMNS]
            ws.append(sample_row)

        output_bytes = io.BytesIO()
        wb.save(output_bytes)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        filename = (
            f"maintops_user_import_sample_{timestamp}.xlsx"
            if sample
            else f"maintops_user_import_template_{timestamp}.xlsx"
        )
        return output_bytes.getvalue(), media_type, filename

    def parse_upload_file(
        self, raw_bytes: bytes, filename: str
    ) -> tuple[list[dict[str, Any]], str]:
        """Parse raw CSV or XLSX bytes into normalized row dictionaries."""
        if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
            raise ValidationError(
                f"File size exceeds maximum allowed limit of 5 MB ({len(raw_bytes)} bytes).",
                detail="FILE_TOO_LARGE",
            )
        if len(raw_bytes) == 0:
            raise ValidationError("Uploaded file is empty.", detail="EMPTY_FILE")

        is_xlsx = raw_bytes.startswith(b"PK\x03\x04") or filename.lower().endswith(".xlsx")
        fmt = "xlsx" if is_xlsx else "csv"

        if is_xlsx:
            rows = self._parse_xlsx(raw_bytes)
        else:
            rows = self._parse_csv(raw_bytes)

        if len(rows) == 0:
            raise ValidationError("File contains no data rows to import.", detail="EMPTY_FILE")
        if len(rows) > MAX_IMPORT_ROWS:
            raise ValidationError(
                f"File exceeds maximum allowed limit of {MAX_IMPORT_ROWS:,} data rows (found {len(rows)} rows).",
                detail="MAX_ROWS_EXCEEDED",
            )

        return rows, fmt

    def _parse_csv(self, raw_bytes: bytes) -> list[dict[str, Any]]:
        """Parse CSV content with UTF-8 BOM and encoding fallbacks."""
        cleaned_bytes = raw_bytes.replace(b"\x00", b"")

        text_content: str | None = None
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                text_content = cleaned_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue

        if text_content is None:
            raise ValidationError("Unable to decode CSV file. Please ensure it is saved as UTF-8.")

        f = io.StringIO(text_content)
        reader = csv.reader(f)

        header_row: list[str] | None = None
        for row in reader:
            if any(cell.strip() for cell in row):
                header_row = [cell.strip() for cell in row]
                break

        if not header_row:
            raise ValidationError("CSV file contains no header row.", detail="EMPTY_FILE")

        seen_headers: set[str] = set()
        normalized_headers: list[str | None] = []
        for h in header_row:
            norm_key = h.lower().strip()
            if not norm_key:
                normalized_headers.append(None)
                continue
            if norm_key in seen_headers:
                raise ValidationError(
                    f"File contains duplicate column header: '{h}'.",
                    detail="DUPLICATE_HEADER",
                )
            seen_headers.add(norm_key)
            mapped_key = HEADER_SYNONYMS.get(norm_key)
            normalized_headers.append(mapped_key)

        if "full_name" not in normalized_headers:
            raise ValidationError(
                "Required column 'Full Name' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )
        if "email" not in normalized_headers:
            raise ValidationError(
                "Required column 'Email' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )
        if "role_code" not in normalized_headers:
            raise ValidationError(
                "Required column 'Role Code' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )

        parsed_rows: list[dict[str, Any]] = []
        row_idx = 1
        for row in reader:
            row_idx += 1
            if not any(cell.strip() for cell in row):
                continue

            row_data: dict[str, Any] = {"_row_number": row_idx}
            for col_idx, col_val in enumerate(row):
                if col_idx < len(normalized_headers):
                    key = normalized_headers[col_idx]
                    if key:
                        val = col_val.strip()
                        row_data[key] = val if val else None

            parsed_rows.append(row_data)

        return parsed_rows

    def _parse_xlsx(self, raw_bytes: bytes) -> list[dict[str, Any]]:
        """Parse XLSX workbook safely checking for zip bombs and formulas."""
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes)) as z:
                total_uncompressed = 0
                entries = z.infolist()
                if len(entries) > MAX_ZIP_ENTRIES:
                    raise ValidationError(
                        f"XLSX archive has too many entries ({len(entries)}).",
                        detail="MALFORMED_XLSX",
                    )
                for entry in entries:
                    total_uncompressed += entry.file_size
                    if total_uncompressed > MAX_UNCOMPRESSED_ZIP_BYTES:
                        raise ValidationError(
                            "XLSX decompressed size exceeds safety threshold (25 MB).",
                            detail="DECOMPRESSION_BOMB_DETECTED",
                        )
        except zipfile.BadZipFile as e:
            raise ValidationError(f"Invalid XLSX file archive: {e}", detail="MALFORMED_XLSX") from e

        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=False)
        ws = wb.active
        if ws is None:
            raise ValidationError("XLSX workbook has no active sheet.", detail="EMPTY_FILE")

        rows_iter = ws.iter_rows(values_only=False)
        header_cells = next(rows_iter, None)
        if not header_cells:
            raise ValidationError("XLSX sheet has no header row.", detail="EMPTY_FILE")

        seen_headers: set[str] = set()
        normalized_headers: list[str | None] = []
        for cell in header_cells:
            cell_val = str(cell.value or "").strip()
            norm_key = cell_val.lower()
            if not norm_key:
                normalized_headers.append(None)
                continue
            if norm_key in seen_headers:
                raise ValidationError(
                    f"File contains duplicate column header: '{cell_val}'.",
                    detail="DUPLICATE_HEADER",
                )
            seen_headers.add(norm_key)
            mapped_key = HEADER_SYNONYMS.get(norm_key)
            normalized_headers.append(mapped_key)

        if "full_name" not in normalized_headers:
            raise ValidationError(
                "Required column 'Full Name' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )
        if "email" not in normalized_headers:
            raise ValidationError(
                "Required column 'Email' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )
        if "role_code" not in normalized_headers:
            raise ValidationError(
                "Required column 'Role Code' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )

        parsed_rows: list[dict[str, Any]] = []
        row_idx = 1
        for cell_row in rows_iter:
            row_idx += 1
            has_value = any(c.value is not None and str(c.value).strip() != "" for c in cell_row)
            if not has_value:
                continue

            row_data: dict[str, Any] = {"_row_number": row_idx}
            for col_idx, cell in enumerate(cell_row):
                if cell.data_type == "f" or (isinstance(cell.value, str) and cell.value.startswith("=")):
                    raise ValidationError(
                        f"Row {row_idx}, column {col_idx + 1} contains a formula cell. "
                        "Formula cells are forbidden in bulk upload files.",
                        detail="FORMULA_CELL_FORBIDDEN",
                    )
                if col_idx < len(normalized_headers):
                    key = normalized_headers[col_idx]
                    if key:
                        val = cell.value
                        if val is None:
                            row_data[key] = None
                        else:
                            s = str(val).strip()
                            row_data[key] = s if s else None

            parsed_rows.append(row_data)

        return parsed_rows

    async def validate_and_import(
        self,
        organization_id: UUID,
        user_id: UUID,
        raw_bytes: bytes,
        filename: str,
    ) -> dict[str, Any]:
        """Validate and import users in a single transaction."""
        rows, fmt = self.parse_upload_file(raw_bytes, filename)

        # Check for existing emails
        existing_emails_stmt = select(User.email).where(User.organization_id == organization_id)
        existing_emails_res = await self.session.execute(existing_emails_stmt)
        existing_emails = {row[0] for row in existing_emails_res.all()}

        # Load organization departments for Department Code resolution
        dept_stmt = select(Department.id, Department.department_code).where(
            Department.organization_id == organization_id,
            Department.status == "ACTIVE",
        )
        dept_res = await self.session.execute(dept_stmt)
        departments_by_code = {row[1].upper(): row[0] for row in dept_res.all()}

        validated_users: list[dict[str, Any]] = []
        errors: list[dict[str, Any]] = []
        created_count = 0
        failed_count = 0

        for r in rows:
            row_num = r["_row_number"]
            row_errors: list[str] = []

            # Validate full_name
            full_name = r.get("full_name")
            if not full_name or not str(full_name).strip():
                row_errors.append("Full Name is required")
            else:
                try:
                    full_name = validate_name(str(full_name).strip(), max_length=150)
                except ValidationError:
                    row_errors.append("Invalid Full Name")

            # Validate email
            email = r.get("email")
            if not email or not str(email).strip():
                row_errors.append("Email is required")
            else:
                try:
                    display_email, _ = EmailNormalizer.normalize(str(email).strip())
                    email = display_email
                    if email in existing_emails:
                        row_errors.append(f"Email '{email}' already exists")
                except ValidationError:
                    row_errors.append("Invalid email format")

            # Validate employee_id
            employee_id = r.get("employee_id")
            if employee_id:
                employee_id = str(employee_id).strip()

            # Validate mobile_number
            mobile_number = r.get("mobile_number")
            if mobile_number:
                try:
                    mobile_number = validate_e164_phone(str(mobile_number).strip())
                except ValidationError:
                    row_errors.append("Invalid mobile number format")

            # Validate role_code
            role_code = r.get("role_code")
            if not role_code or not str(role_code).strip():
                row_errors.append("Role Code is required")
            else:
                role_code = str(role_code).strip().upper()

            # Validate department_code (optional)
            department_code = r.get("department_code")
            department_id = None
            if department_code and str(department_code).strip():
                department_code = str(department_code).strip().upper()
                department_id = departments_by_code.get(department_code)
                if department_id is None:
                    row_errors.append(
                        f"Department Code '{department_code}' does not match any active department"
                    )

            if row_errors:
                failed_count += 1
                errors.append({
                    "row": row_num,
                    "email": email,
                    "errors": row_errors,
                })
            else:
                validated_users.append({
                    "full_name": full_name,
                    "email": email,
                    "employee_id": employee_id,
                    "mobile_number": mobile_number,
                    "role_codes": [role_code],
                    "department_id": department_id,
                })
                existing_emails.add(email)
                created_count += 1

        return {
            "message": f"Import completed: {created_count} users created, {failed_count} failed",
            "created_count": created_count,
            "failed_count": failed_count,
            "errors": errors if errors else None,
            "validated_users": validated_users,
        }
