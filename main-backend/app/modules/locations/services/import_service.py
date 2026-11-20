"""Location Bulk Import Service (Milestone 9 Phase 4).

Provides CSV/XLSX template generation, streaming upload parsing, multi-phase dry-run validation,
graph-based cycle detection, topological sorting, HMAC-SHA256 validation tokens, and atomic
single-transaction commit with replay prevention.
"""

from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import io
import json
import time
import zipfile
import zoneinfo
from collections.abc import Collection
from dataclasses import dataclass
from graphlib import CycleError, TopologicalSorter
from typing import Any
from uuid import UUID, uuid4

import openpyxl
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ConflictError, ValidationError
from app.modules.identity.models import Department, OrganizationSetting, User
from app.modules.locations.models.location import Location
from app.modules.locations.models.location_type import LocationType, LocationTypeTransition
from app.modules.locations.repositories.location_repository import LocationRepository
from app.modules.locations.repositories.location_type_repository import LocationTypeRepository
from app.modules.locations.schemas.import_schema import (
    ImportCommitResponse,
    ImportDryRunResponse,
    ValidationIssue,
)
from app.modules.locations.services.configuration import (
    acquire_hierarchy_shared_lock,
    is_multi_site_enabled,
)

CANONICAL_HEADERS: list[str] = [
    "location_code",
    "name",
    "type_code",
    "parent_code",
    "status",
    "description",
    "address",
    "timezone",
    "department",
    "barcode_value",
]

DEFAULT_MAX_ROWS = 5000
DEFAULT_MAX_FILE_SIZE_MB = 20
TOKEN_PURPOSE = "location_bulk_commit"
TOKEN_VERSION = 1
TOKEN_EXPIRY_SECONDS = 900  # 15 minutes


@dataclass
class ParsedRow:
    """In-memory representation of an imported data row."""

    row_number: int  # 1-based source row index (header is 1, data starts at 2)
    location_code: str | None
    name: str
    type_code: str
    parent_code: str | None
    status: str
    description: str | None
    address: str | None
    timezone: str | None
    department: str | None
    barcode_value: str | None


class LocationImportService:
    """Service orchestrating CSV/XLSX bulk location import."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = LocationRepository(session)
        self.type_repo = LocationTypeRepository(session)

    # ── Settings Helpers ───────────────────────────────────────────────────────

    async def _get_import_settings(self) -> tuple[int, int, str, str]:
        """Fetch import and code generation settings from OrganizationSetting."""
        stmt = select(OrganizationSetting.settings_json).limit(1)
        res = await self.session.execute(stmt)
        settings = res.scalar_one_or_none() or {}

        max_rows = int(settings.get("location.import_max_rows", DEFAULT_MAX_ROWS))
        max_file_size_mb = int(
            settings.get("location.import_max_file_size_mb", DEFAULT_MAX_FILE_SIZE_MB)
        )
        code_mode = str(settings.get("location.code_mode", "AUTO")).upper()
        code_prefix = str(settings.get("location.code_prefix", "LOC-"))
        return max_rows, max_file_size_mb, code_mode, code_prefix

    # ── Template Generation ────────────────────────────────────────────────────

    def generate_template(self, format_type: str = "csv") -> tuple[bytes, str, str]:
        """Generate a blank import template in CSV or XLSX format.

        Returns (content_bytes, media_type, filename).
        """
        fmt = format_type.strip().lower()
        if fmt == "csv":
            output = io.StringIO()
            writer = csv.writer(output, lineterminator="\r\n")
            writer.writerow(CANONICAL_HEADERS)
            content = output.getvalue().encode("utf-8")
            return content, "text/csv; charset=utf-8", "locations_template.csv"

        if fmt == "xlsx":
            wb = openpyxl.Workbook()
            ws = wb.active
            if ws is None:
                ws = wb.create_sheet(title="Locations")
            else:
                ws.title = "Locations"

            ws.append(CANONICAL_HEADERS)
            out = io.BytesIO()
            wb.save(out)
            wb.close()
            content = out.getvalue()
            return (
                content,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "locations_template.xlsx",
            )

        raise ValidationError(
            f"Unsupported template format '{format_type}'. Supported formats are 'csv' and 'xlsx'.",
            detail="UNSUPPORTED_FORMAT",
        )

    # ── Upload Reading & Stream Byte Limiting ──────────────────────────────────

    async def read_uploaded_bytes(
        self, file_stream: Any, filename: str | None = None
    ) -> tuple[bytes, str]:
        """Read uploaded file into memory strictly bounded by the configured size limit."""
        _, max_mb, _, _ = await self._get_import_settings()
        max_bytes = max_mb * 1024 * 1024

        chunks: list[bytes] = []
        bytes_read = 0

        while True:
            chunk = await file_stream.read(64 * 1024)
            if not chunk:
                break
            bytes_read += len(chunk)
            if bytes_read > max_bytes:
                raise ValidationError(
                    f"Uploaded file exceeds maximum permitted size of {max_mb} MB.",
                    detail="FILE_SIZE_EXCEEDED",
                )
            chunks.append(chunk)

        raw_bytes = b"".join(chunks)
        if not raw_bytes:
            raise ValidationError("Uploaded file is empty.", detail="EMPTY_FILE")

        fmt = "csv"
        fname = (filename or "").lower()
        if fname.endswith(".xlsm"):
            raise ValidationError(
                "Macro-enabled workbooks (.xlsm) are not permitted.",
                detail="UNSUPPORTED_FORMAT",
            )
        if fname.endswith(".xlsx"):
            fmt = "xlsx"
        elif fname.endswith(".csv"):
            fmt = "csv"
        elif raw_bytes.startswith(b"PK\x03\x04"):
            fmt = "xlsx"
        else:
            fmt = "csv"

        return raw_bytes, fmt

    # ── File Parsing ───────────────────────────────────────────────────────────

    def parse_file(
        self, raw_bytes: bytes, fmt: str, max_rows: int
    ) -> tuple[list[ParsedRow], list[ValidationIssue]]:
        """Parse raw file bytes into normalized ParsedRows and header-level issues."""
        if fmt == "csv":
            return self._parse_csv(raw_bytes, max_rows)
        if fmt == "xlsx":
            return self._parse_xlsx(raw_bytes, max_rows)
        raise ValidationError(f"Unsupported format '{fmt}'.", detail="UNSUPPORTED_FORMAT")

    def _parse_csv(
        self, raw_bytes: bytes, max_rows: int
    ) -> tuple[list[ParsedRow], list[ValidationIssue]]:
        """Parse CSV with UTF-8 / UTF-8-BOM support and header normalization."""
        issues: list[ValidationIssue] = []

        # Decode with utf-8-sig to automatically strip BOM if present
        try:
            text_content = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            issues.append(
                ValidationIssue(
                    row_number=1,
                    error_code="INVALID_ENCODING",
                    message=f"File encoding is invalid: {exc}. Must be valid UTF-8.",
                )
            )
            return [], issues

        reader = csv.reader(io.StringIO(text_content))
        try:
            raw_headers = next(reader)
        except StopIteration:
            issues.append(
                ValidationIssue(
                    row_number=1,
                    error_code="EMPTY_FILE",
                    message="CSV file does not contain a header row.",
                )
            )
            return [], issues

        header_issues, col_map = self._validate_headers(raw_headers)
        if header_issues:
            return [], header_issues

        rows: list[ParsedRow] = []
        source_row_num = 1  # Header is row 1

        for row_values in reader:
            source_row_num += 1
            # Skip completely empty rows
            if not any(val.strip() for val in row_values):
                continue

            has_formula = False
            for idx, val in enumerate(row_values):
                if val.strip().startswith("="):
                    has_formula = True
                    issues.append(
                        ValidationIssue(
                            row_number=source_row_num,
                            field_name=(
                                CANONICAL_HEADERS[idx] if idx < len(CANONICAL_HEADERS) else None
                            ),
                            error_code="FORMULA_CELL_FORBIDDEN",
                            message="Formula expressions are strictly forbidden in import fields.",
                        )
                    )

            if len(rows) >= max_rows:
                raise ValidationError(
                    f"File exceeds the maximum permitted row limit of {max_rows} data rows.",
                    detail="EXCEEDED_MAX_ROWS",
                )

            if not has_formula:
                parsed = self._extract_parsed_row(source_row_num, row_values, col_map)
                rows.append(parsed)

        return rows, issues

    def _parse_xlsx(
        self, raw_bytes: bytes, max_rows: int
    ) -> tuple[list[ParsedRow], list[ValidationIssue]]:
        """Parse XLSX safely using read_only=True and defensive checks against macros/formulas."""
        issues: list[ValidationIssue] = []

        # Validate ZIP structure and guard against zip bombs
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
                total_uncompressed = sum(info.file_size for info in zf.infolist())
                if total_uncompressed > 100 * 1024 * 1024:  # 100 MB uncompressed limit
                    issues.append(
                        ValidationIssue(
                            row_number=1,
                            error_code="SUSPICIOUS_ARCHIVE",
                            message="XLSX archive uncompressed expansion exceeds safety limits.",
                        )
                    )
                    return [], issues
                # Check for macro components
                for item in zf.namelist():
                    if "vbaProject.bin" in item or item.endswith(".bin"):
                        issues.append(
                            ValidationIssue(
                                row_number=1,
                                error_code="UNSUPPORTED_FORMAT",
                                message=(
                                    "Workbook contains binary macros or unsupported components."
                                ),
                            )
                        )
                        return [], issues
        except zipfile.BadZipFile:
            issues.append(
                ValidationIssue(
                    row_number=1,
                    error_code="INVALID_WORKBOOK",
                    message="File is not a valid XLSX spreadsheet or is corrupted.",
                )
            )
            return [], issues

        wb = None
        try:
            wb = openpyxl.load_workbook(
                io.BytesIO(raw_bytes),
                read_only=True,
                data_only=False,
                keep_links=False,
            )
        except Exception as exc:
            issues.append(
                ValidationIssue(
                    row_number=1,
                    error_code="INVALID_WORKBOOK",
                    message=f"Could not open XLSX workbook: {exc}",
                )
            )
            return [], issues

        try:
            # Deterministic sheet lookup: 'Locations' (case-insensitive) or first worksheet
            ws = None
            for name in wb.sheetnames:
                if name.strip().lower() == "locations":
                    ws = wb[name]
                    break
            if ws is None:
                ws = wb.active

            if ws is None:
                issues.append(
                    ValidationIssue(
                        row_number=1,
                        error_code="MISSING_WORKSHEET",
                        message="Workbook does not contain any readable worksheets.",
                    )
                )
                return [], issues

            rows_iter = ws.iter_rows(values_only=False)
            try:
                header_cells = next(rows_iter)
            except StopIteration:
                issues.append(
                    ValidationIssue(
                        row_number=1,
                        error_code="EMPTY_FILE",
                        message="Worksheet is empty and contains no headers.",
                    )
                )
                return [], issues

            raw_headers = [str(cell.value or "").strip() for cell in header_cells]
            header_issues, col_map = self._validate_headers(raw_headers)
            if header_issues:
                return [], header_issues

            rows: list[ParsedRow] = []
            source_row_num = 1

            for row_cells in rows_iter:
                source_row_num += 1
                row_values: list[str] = []
                has_formula = False
                has_non_empty = False

                for idx, cell in enumerate(row_cells):
                    val = cell.value
                    if val is None:
                        row_values.append("")
                        continue

                    val_str = str(val).strip()
                    if val_str:
                        has_non_empty = True

                    # Detect formula cells through cell type and expression representation
                    is_formula = False
                    if getattr(cell, "data_type", None) == "f":
                        is_formula = True
                    elif isinstance(val, str) and val.strip().startswith("="):
                        is_formula = True

                    if is_formula:
                        has_formula = True
                        issues.append(
                            ValidationIssue(
                                row_number=source_row_num,
                                field_name=(
                                    CANONICAL_HEADERS[idx] if idx < len(CANONICAL_HEADERS) else None
                                ),
                                error_code="FORMULA_CELL_FORBIDDEN",
                                message=(
                                    "Workbook formulas are strictly forbidden in import fields."
                                ),
                            )
                        )

                    row_values.append(val_str)

                if not has_non_empty:
                    continue

                if len(rows) >= max_rows:
                    raise ValidationError(
                        f"File exceeds the maximum permitted row limit of {max_rows} data rows.",
                        detail="EXCEEDED_MAX_ROWS",
                    )

                if not has_formula:
                    parsed = self._extract_parsed_row(source_row_num, row_values, col_map)
                    rows.append(parsed)

            return rows, issues
        finally:
            if wb:
                wb.close()

    def _validate_headers(
        self, raw_headers: list[str]
    ) -> tuple[list[ValidationIssue], dict[str, int]]:
        """Validate header normalization, duplicates, missing headers, and unknown headers."""
        issues: list[ValidationIssue] = []
        normalized: list[str] = [h.strip().lower() for h in raw_headers if h is not None]

        # Check duplicate headers
        seen: set[str] = set()
        duplicates: set[str] = set()
        for h in normalized:
            if h in seen:
                duplicates.add(h)
            seen.add(h)

        if duplicates:
            issues.append(
                ValidationIssue(
                    row_number=1,
                    error_code="DUPLICATE_HEADER",
                    message=f"Duplicate column headers found: {', '.join(sorted(duplicates))}.",
                )
            )

        # Check missing canonical headers
        missing = [h for h in CANONICAL_HEADERS if h not in seen]
        if missing:
            issues.append(
                ValidationIssue(
                    row_number=1,
                    error_code="MISSING_HEADER",
                    message=f"Required canonical headers are missing: {', '.join(missing)}.",
                )
            )

        # Check unrecognized extra headers
        canonical_set = set(CANONICAL_HEADERS)
        extra = [h for h in normalized if h and h not in canonical_set]
        if extra:
            issues.append(
                ValidationIssue(
                    row_number=1,
                    error_code="INVALID_HEADER",
                    message=f"Unrecognized extra column headers found: {', '.join(extra)}.",
                )
            )

        if issues:
            return issues, {}

        # Build column index map: canonical_name -> index
        col_map = {h: idx for idx, h in enumerate(normalized) if h in canonical_set}
        return [], col_map

    def _extract_parsed_row(
        self,
        row_number: int,
        row_values: list[str],
        col_map: dict[str, int],
    ) -> ParsedRow:
        """Extract a strongly-typed ParsedRow from raw row values based on column mapping."""

        def get_val(col: str) -> str | None:
            idx = col_map.get(col)
            if idx is not None and idx < len(row_values):
                val = row_values[idx].strip()
                return val if val else None
            return None

        status_val = get_val("status")
        return ParsedRow(
            row_number=row_number,
            location_code=get_val("location_code"),
            name=get_val("name") or "",
            type_code=get_val("type_code") or "",
            parent_code=get_val("parent_code"),
            status=status_val.upper() if status_val else "ACTIVE",
            description=get_val("description"),
            address=get_val("address"),
            timezone=get_val("timezone"),
            department=get_val("department"),
            barcode_value=get_val("barcode_value"),
        )

    # ── Validation Engine (Stage 4B) ───────────────────────────────────────────

    async def validate_import(
        self,
        rows: list[ParsedRow],
        actor: User,
        effective_permissions: Collection[str] | None = None,
        pre_existing_issues: list[ValidationIssue] | None = None,
    ) -> tuple[list[ValidationIssue], list[ValidationIssue], list[str]]:
        """Execute full multi-phase dry-run validation against business rules and live DB state.

        Returns (errors, warnings, deterministic_execution_order).
        """
        errors: list[ValidationIssue] = list(pre_existing_issues or [])
        warnings: list[ValidationIssue] = []

        if not rows:
            errors.append(
                ValidationIssue(
                    row_number=1,
                    error_code="EMPTY_DATA",
                    message="File contains zero valid data rows to import.",
                )
            )
            return errors, warnings, []

        _max_rows, _, code_mode, _code_prefix = await self._get_import_settings()

        # ── Phase 1: In-Memory Syntax, Duplicates & Enums ──────────────────────
        code_occurrences: dict[str, list[int]] = {}
        barcode_occurrences: dict[str, list[int]] = {}

        for row in rows:
            # 1.1 Name validation
            if not row.name:
                errors.append(
                    ValidationIssue(
                        row_number=row.row_number,
                        location_code=row.location_code,
                        field_name="name",
                        error_code="MISSING_REQUIRED_FIELD",
                        message="Location name is mandatory.",
                    )
                )
            elif len(row.name) > 160:
                errors.append(
                    ValidationIssue(
                        row_number=row.row_number,
                        location_code=row.location_code,
                        field_name="name",
                        error_code="MAX_LENGTH_EXCEEDED",
                        message="Location name cannot exceed 160 characters.",
                    )
                )

            # 1.2 Type code mandatory
            if not row.type_code:
                errors.append(
                    ValidationIssue(
                        row_number=row.row_number,
                        location_code=row.location_code,
                        field_name="type_code",
                        error_code="MISSING_REQUIRED_FIELD",
                        message="Location type_code is mandatory.",
                    )
                )

            # 1.3 Status enum
            if row.status == "ARCHIVED":
                errors.append(
                    ValidationIssue(
                        row_number=row.row_number,
                        location_code=row.location_code,
                        field_name="status",
                        error_code="ARCHIVED_STATUS_NOT_ALLOWED",
                        message="Importing ARCHIVED locations is not permitted.",
                    )
                )
            elif row.status not in ("ACTIVE", "INACTIVE"):
                errors.append(
                    ValidationIssue(
                        row_number=row.row_number,
                        location_code=row.location_code,
                        field_name="status",
                        error_code="INVALID_STATUS",
                        message=f"Status '{row.status}' is invalid. Must be ACTIVE or INACTIVE.",
                    )
                )

            # 1.4 Barcode validation
            if row.barcode_value:
                if len(row.barcode_value) > 100:
                    errors.append(
                        ValidationIssue(
                            row_number=row.row_number,
                            location_code=row.location_code,
                            field_name="barcode_value",
                            error_code="MAX_LENGTH_EXCEEDED",
                            message="Barcode value cannot exceed 100 characters.",
                        )
                    )
                bc_key = row.barcode_value
                barcode_occurrences.setdefault(bc_key, []).append(row.row_number)

            # 1.5 Timezone validation
            if row.timezone:
                try:
                    zoneinfo.ZoneInfo(row.timezone)
                except Exception:
                    errors.append(
                        ValidationIssue(
                            row_number=row.row_number,
                            location_code=row.location_code,
                            field_name="timezone",
                            error_code="INVALID_TIMEZONE",
                            message=(
                                f"Timezone '{row.timezone}' is not a valid IANA timezone."
                            ),
                        )
                    )

            # 1.6 In-file location code tracking
            if row.location_code:
                code_key = row.location_code.upper()
                code_occurrences.setdefault(code_key, []).append(row.row_number)

        # Duplicate location codes within the file
        for code_key, row_nums in code_occurrences.items():
            if len(row_nums) > 1:
                row_list_str = ", ".join(str(r) for r in row_nums)
                for r_num in row_nums:
                    errors.append(
                        ValidationIssue(
                            row_number=r_num,
                            location_code=code_key,
                            field_name="location_code",
                            error_code="DUPLICATE_LOCATION_CODE",
                            message=(
                                f"Code '{code_key}' is duplicated in file (rows {row_list_str})."
                            ),
                        )
                    )

        # Duplicate barcode values within the file
        for bc_val, row_nums in barcode_occurrences.items():
            if len(row_nums) > 1:
                row_list_str = ", ".join(str(r) for r in row_nums)
                for r_num in row_nums:
                    errors.append(
                        ValidationIssue(
                            row_number=r_num,
                            field_name="barcode_value",
                            error_code="DUPLICATE_BARCODE",
                            message=(
                                f"Barcode '{bc_val}' is duplicated in file (rows {row_list_str})."
                            ),
                        )
                    )

        # ── Phase 2: Hierarchy Graph, Cycle Detection & V1.2 Order ────────────
        in_file_rows_by_code: dict[str, ParsedRow] = {}
        for r in rows:
            if r.location_code:
                in_file_rows_by_code[r.location_code.upper()] = r

        # In-file referenced parent tracking
        referenced_in_file_parent_codes: set[str] = set()
        for r in rows:
            if r.parent_code and r.parent_code.upper() in in_file_rows_by_code:
                referenced_in_file_parent_codes.add(r.parent_code.upper())

        # Check self-references
        for r in rows:
            if (
                r.location_code
                and r.parent_code
                and r.location_code.upper() == r.parent_code.upper()
            ):
                errors.append(
                    ValidationIssue(
                        row_number=r.row_number,
                        location_code=r.location_code,
                        field_name="parent_code",
                        error_code="SELF_REFERENCE",
                        message="Location cannot reference itself as parent.",
                    )
                )

        # Check in-file circular references using TopologicalSorter
        ts_graph: dict[str, set[str]] = {}
        for r in rows:
            if r.location_code:
                node_code = r.location_code.upper()
                ts_graph.setdefault(node_code, set())
                if r.parent_code and r.parent_code.upper() in in_file_rows_by_code:
                    ts_graph[node_code].add(r.parent_code.upper())

        cycle_nodes: set[str] = set()
        if ts_graph:
            try:
                sorter = TopologicalSorter(ts_graph)
                sorter.prepare()
            except CycleError as exc:
                cycle_nodes = set(exc.args[1]) if len(exc.args) > 1 else set()
                # Find path for diagnostics
                cycle_list = list(cycle_nodes)
                cycle_path_repr = (
                    " → ".join([*cycle_list, cycle_list[0]]) if cycle_list else "circular path"
                )
                for r in rows:
                    if r.location_code and r.location_code.upper() in cycle_nodes:
                        errors.append(
                            ValidationIssue(
                                row_number=r.row_number,
                                location_code=r.location_code,
                                field_name="parent_code",
                                error_code="CIRCULAR_REFERENCE",
                                message=(
                                    f"Circular reference detected in hierarchy: {cycle_path_repr}."
                                ),
                            )
                        )

        # V1.2 Earlier-Row Rule: An in-file parent must appear EARLIER than its child
        for r in rows:
            if r.parent_code:
                p_code = r.parent_code.upper()
                if p_code in in_file_rows_by_code:
                    p_row = in_file_rows_by_code[p_code]
                    if p_row.row_number > r.row_number:
                        errors.append(
                            ValidationIssue(
                                row_number=r.row_number,
                                location_code=r.location_code,
                                field_name="parent_code",
                                error_code="PARENT_MUST_PRECEDE_CHILD",
                                message=(
                                    f"Parent '{r.parent_code}' at row {p_row.row_number} is "
                                    f"later than child at row {r.row_number}. "
                                    "Parents must precede children."
                                ),
                            )
                        )
                    # Inactive in-file parent with child check
                    if p_row.status == "INACTIVE":
                        errors.append(
                            ValidationIssue(
                                row_number=r.row_number,
                                location_code=r.location_code,
                                field_name="parent_code",
                                error_code="INACTIVE_PARENT_WITH_CHILDREN",
                                message=(
                                    f"In-file parent '{r.parent_code}' is marked INACTIVE. "
                                    "Cannot create child locations beneath an inactive parent."
                                ),
                            )
                        )

        # ── Phase 3: Batched Database Lookups ──────────────────────────────────
        db_parent_codes_to_lookup = {
            r.parent_code.upper()
            for r in rows
            if r.parent_code and r.parent_code.upper() not in in_file_rows_by_code
        }
        all_codes_to_lookup = {r.location_code.upper() for r in rows if r.location_code}
        all_barcodes_to_lookup = {r.barcode_value for r in rows if r.barcode_value}
        all_type_codes_to_lookup = {r.type_code.upper() for r in rows if r.type_code}
        all_dept_strings_to_lookup = {
            r.department.strip() for r in rows if r.department and r.department.strip()
        }

        # 3.1 Location codes existing in DB
        db_existing_codes: set[str] = set()
        if all_codes_to_lookup:
            stmt = select(func.upper(Location.location_code)).where(
                func.upper(Location.location_code).in_(all_codes_to_lookup)
            )
            res = await self.session.execute(stmt)
            db_existing_codes = set(res.scalars().all())

        for r in rows:
            if r.location_code and r.location_code.upper() in db_existing_codes:
                errors.append(
                    ValidationIssue(
                        row_number=r.row_number,
                        location_code=r.location_code,
                        field_name="location_code",
                        error_code="LOCATION_CODE_EXISTS",
                        message=(
                            f"Location code '{r.location_code}' already exists in the database."
                        ),
                    )
                )

        # 3.2 Barcodes existing in DB
        db_existing_barcodes: set[str] = set()
        if all_barcodes_to_lookup:
            stmt = select(Location.barcode_value).where(
                Location.barcode_value.in_(all_barcodes_to_lookup)
            )
            res = await self.session.execute(stmt)
            db_existing_barcodes = {bc for bc in res.scalars().all() if bc is not None}

        for r in rows:
            if r.barcode_value and r.barcode_value in db_existing_barcodes:
                errors.append(
                    ValidationIssue(
                        row_number=r.row_number,
                        location_code=r.location_code,
                        field_name="barcode_value",
                        error_code="BARCODE_EXISTS",
                        message=(
                            f"Barcode '{r.barcode_value}' is assigned to an existing location."
                        ),
                    )
                )

        # 3.3 Location Types lookup
        db_types: dict[str, LocationType] = {}
        if all_type_codes_to_lookup:
            stmt = select(LocationType).where(
                func.upper(LocationType.code).in_(all_type_codes_to_lookup)
            )
            res = await self.session.execute(stmt)
            for t in res.scalars().all():
                db_types[t.code.upper()] = t

        multi_site = await is_multi_site_enabled(self.session)
        for r in rows:
            if r.type_code:
                lt = db_types.get(r.type_code.upper())
                if lt is None or not lt.is_active:
                    errors.append(
                        ValidationIssue(
                            row_number=r.row_number,
                            location_code=r.location_code,
                            field_name="type_code",
                            error_code="INVALID_LOCATION_TYPE",
                            message=f"Location type '{r.type_code}' does not exist or is inactive.",
                        )
                    )
                elif not multi_site and lt.code.upper() == "SITE":
                    errors.append(
                        ValidationIssue(
                            row_number=r.row_number,
                            location_code=r.location_code,
                            field_name="type_code",
                            error_code="TYPE_DISABLED",
                            message="Location type 'SITE' is not enabled for this installation.",
                        )
                    )

        # 3.4 DB Parents lookup
        db_parents: dict[str, Location] = {}
        if db_parent_codes_to_lookup:
            stmt = (
                select(Location)
                .where(func.upper(Location.location_code).in_(db_parent_codes_to_lookup))
                .execution_options(populate_existing=True)
            )
            res = await self.session.execute(stmt)
            for p in res.scalars().all():
                db_parents[p.location_code.upper()] = p

        for r in rows:
            if r.parent_code and r.parent_code.upper() not in in_file_rows_by_code:
                p_code = r.parent_code.upper()
                parent_loc = db_parents.get(p_code)
                if parent_loc is None:
                    errors.append(
                        ValidationIssue(
                            row_number=r.row_number,
                            location_code=r.location_code,
                            field_name="parent_code",
                            error_code="UNKNOWN_PARENT",
                            message=(
                                f"Referenced parent location '{r.parent_code}' does not exist."
                            ),
                        )
                    )
                elif parent_loc.status != "ACTIVE":
                    errors.append(
                        ValidationIssue(
                            row_number=r.row_number,
                            location_code=r.location_code,
                            field_name="parent_code",
                            error_code="PARENT_NOT_ACTIVE",
                            message=(
                                f"Parent location '{r.parent_code}' is {parent_loc.status}. "
                                "Parent location must be ACTIVE."
                            ),
                        )
                    )

        # 3.5 Location Type Transitions & Root Type verification
        type_ids_to_fetch = {t.id for t in db_types.values()}
        for p in db_parents.values():
            type_ids_to_fetch.add(p.location_type_id)

        allowed_transitions: set[tuple[UUID, UUID]] = set()
        if type_ids_to_fetch:
            stmt = select(
                LocationTypeTransition.parent_type_id,
                LocationTypeTransition.child_type_id,
            ).where(
                LocationTypeTransition.parent_type_id.in_(type_ids_to_fetch),
                LocationTypeTransition.child_type_id.in_(type_ids_to_fetch),
            )
            res = await self.session.execute(stmt)
            for pt_id, ct_id in res.all():
                allowed_transitions.add((pt_id, ct_id))

        for r in rows:
            child_lt = db_types.get(r.type_code.upper())
            if child_lt is None or not child_lt.is_active:
                continue

            if not r.parent_code:
                # Root location check
                if not multi_site:
                    if child_lt.code.upper() != "PLANT":
                        errors.append(
                            ValidationIssue(
                                row_number=r.row_number,
                                location_code=r.location_code,
                                field_name="type_code",
                                error_code="NOT_ROOT_TYPE",
                                message=(
                                    f"Type '{child_lt.code}' is not permitted as a root location."
                                ),
                            )
                        )
                else:
                    if child_lt.code.upper() != "SITE":
                        errors.append(
                            ValidationIssue(
                                row_number=r.row_number,
                                location_code=r.location_code,
                                field_name="type_code",
                                error_code="NOT_ROOT_TYPE",
                                message=(
                                    f"Type '{child_lt.code}' is not permitted as a root location."
                                ),
                            )
                        )
            else:
                p_code = r.parent_code.upper()
                parent_type_id: UUID | None = None
                parent_type_code: str = "UNKNOWN"

                if p_code in in_file_rows_by_code:
                    p_row = in_file_rows_by_code[p_code]
                    p_lt = db_types.get(p_row.type_code.upper())
                    if p_lt:
                        parent_type_id = p_lt.id
                        parent_type_code = p_lt.code
                elif p_code in db_parents:
                    parent_loc = db_parents[p_code]
                    parent_type_id = parent_loc.location_type_id
                    # Lookup parent type code if present
                    for lt in db_types.values():
                        if lt.id == parent_type_id:
                            parent_type_code = lt.code
                            break

                if not multi_site and parent_type_code.upper() == "SITE":
                    errors.append(
                        ValidationIssue(
                            row_number=r.row_number,
                            location_code=r.location_code,
                            field_name="parent_code",
                            error_code="TYPE_DISABLED",
                            message=(
                                "Parent location type 'SITE' is not enabled for this installation."
                            ),
                        )
                    )

                if parent_type_id is not None:
                    if (parent_type_id, child_lt.id) not in allowed_transitions:
                        errors.append(
                            ValidationIssue(
                                row_number=r.row_number,
                                location_code=r.location_code,
                                field_name="type_code",
                                error_code="INVALID_TYPE_TRANSITION",
                                message=(
                                    f"Hierarchy transition from '{parent_type_code}' to "
                                    f"'{child_lt.code}' is not permitted."
                                ),
                            )
                        )

        # 3.6 Departments lookup
        resolved_departments: dict[str, UUID] = {}
        if all_dept_strings_to_lookup:
            dept_strings_lower = [d.lower() for d in all_dept_strings_to_lookup]
            stmt = select(Department).where(
                (func.lower(Department.department_code).in_(dept_strings_lower))
                | (func.lower(Department.name).in_(dept_strings_lower)),
                Department.status == "ACTIVE",
            )
            res = await self.session.execute(stmt)
            active_depts = list(res.scalars().all())

            for d_str in all_dept_strings_to_lookup:
                d_lower = d_str.lower()
                matches = [
                    d
                    for d in active_depts
                    if d.department_code.lower() == d_lower or d.name.lower() == d_lower
                ]
                if not matches:
                    for r in rows:
                        if r.department and r.department.strip() == d_str:
                            errors.append(
                                ValidationIssue(
                                    row_number=r.row_number,
                                    location_code=r.location_code,
                                    field_name="department",
                                    error_code="UNKNOWN_DEPARTMENT",
                                    message=(
                                        f"Department '{d_str}' does not exist or is not ACTIVE."
                                    ),
                                )
                            )
                elif len(matches) > 1:
                    for r in rows:
                        if r.department and r.department.strip() == d_str:
                            errors.append(
                                ValidationIssue(
                                    row_number=r.row_number,
                                    location_code=r.location_code,
                                    field_name="department",
                                    error_code="AMBIGUOUS_DEPARTMENT",
                                    message=(
                                        f"Department '{d_str}' matches multiple departments."
                                    ),
                                )
                            )
                else:
                    resolved_departments[d_str] = matches[0].id

        # ── Phase 4: Stage 3F Location Scope Boundary Verification ────────────
        is_global = await self.repo.is_user_globally_scoped(actor.id)
        if not is_global:
            # Restricted user rules:
            # 1. Roots are strictly forbidden
            for r in rows:
                if not r.parent_code:
                    errors.append(
                        ValidationIssue(
                            row_number=r.row_number,
                            location_code=r.location_code,
                            field_name="parent_code",
                            error_code="RESTRICTED_ROOT_FORBIDDEN",
                            message="Restricted users cannot create root locations.",
                        )
                    )
                else:
                    # If parent is DB parent, verify it's in caller's scope
                    p_code = r.parent_code.upper()
                    if p_code in db_parents:
                        parent_loc = db_parents[p_code]
                        in_scope = await self.repo.is_location_in_user_scope(
                            actor.id, parent_loc.id
                        )
                        if not in_scope:
                            errors.append(
                                ValidationIssue(
                                    row_number=r.row_number,
                                    location_code=r.location_code,
                                    field_name="parent_code",
                                    error_code="PARENT_OUT_OF_SCOPE",
                                    message=(
                                        f"Parent '{r.parent_code}' is outside user access scope."
                                    ),
                                )
                            )

        # ── Phase 5: Code Mode & Generation Policy ────────────────────────────
        for r in rows:
            if code_mode == "MANUAL":
                if not r.location_code:
                    errors.append(
                        ValidationIssue(
                            row_number=r.row_number,
                            field_name="location_code",
                            error_code="LOCATION_CODE_REQUIRED",
                            message="Location code is required when code mode is MANUAL.",
                        )
                    )
            elif code_mode == "AUTO":
                # Approved Option B: In AUTO mode, explicit location_code is permitted
                # for newly created imported locations when the caller holds 'locations.import'.
                # Case-insensitive uniqueness and code format constraints continue to be verified.
                # Note: modifying existing location codes still requires 'locations.change_code'.
                pass

        # Check for un-coded in-file parents in AUTO mode
        for r in rows:
            if not r.location_code:
                # If any child row references an in-file parent that has no code, that is impossible
                # because the child would have needed a parent_code to reference it.
                pass

        # ── Phase 6: Deterministic Execution Order ─────────────────────────────
        execution_order: list[str] = []
        if not errors:
            sorter_graph: dict[str, set[str]] = {}
            for r in rows:
                code_id = r.location_code.upper() if r.location_code else f"ROW_{r.row_number}"
                sorter_graph.setdefault(code_id, set())
                if r.parent_code and r.parent_code.upper() in in_file_rows_by_code:
                    sorter_graph[code_id].add(r.parent_code.upper())

            try:
                ts = TopologicalSorter(sorter_graph)
                execution_order = list(ts.static_order())
            except Exception:
                execution_order = [
                    (r.location_code.upper() if r.location_code else f"ROW_{r.row_number}")
                    for r in sorted(rows, key=lambda x: x.row_number)
                ]

        return errors, warnings, execution_order

    # ── Dry-Run Orchestration (Stage 4B) ───────────────────────────────────────

    async def dry_run_import(
        self,
        raw_bytes: bytes,
        filename: str,
        fmt: str,
        actor: User,
        effective_permissions: Collection[str] | None = None,
    ) -> ImportDryRunResponse:
        """Execute complete non-mutating validation and return signed token if can_commit=True."""
        max_rows, _, _, _ = await self._get_import_settings()
        file_checksum = hashlib.sha256(raw_bytes).hexdigest()

        rows, parse_issues = self.parse_file(raw_bytes, fmt, max_rows)
        errors, warnings, execution_order = await self.validate_import(
            rows=rows,
            actor=actor,
            effective_permissions=effective_permissions,
            pre_existing_issues=parse_issues,
        )

        invalid_rows_set = {e.row_number for e in errors}
        total_rows = len(rows)
        total_invalid_rows = len(invalid_rows_set)
        total_valid_rows = total_rows - total_invalid_rows
        can_commit = (total_invalid_rows == 0) and (len(errors) == 0) and (total_rows > 0)

        validation_token = None
        if can_commit:
            validation_token = self._generate_validation_token(
                actor_id=actor.id,
                file_checksum=file_checksum,
                source_format=fmt,
                total_rows=total_rows,
            )

        return ImportDryRunResponse(
            original_filename=filename,
            file_checksum=file_checksum,
            source_format=fmt,  # type: ignore[arg-type]
            total_rows=total_rows,
            total_valid_rows=total_valid_rows,
            total_invalid_rows=total_invalid_rows,
            total_warnings=len(warnings),
            can_commit=can_commit,
            validation_token=validation_token,
            errors=errors,
            warnings=warnings,
            execution_order=execution_order,
        )

    # ── Token Generation & Verification (Stage 4C) ─────────────────────────────

    def _get_signing_key(self) -> bytes:
        """Derive an isolated HMAC-SHA256 key from application secrets."""
        settings = get_settings()
        secret = settings.jwt_secret
        return hmac.new(secret.encode("utf-8"), b"location_bulk_commit", hashlib.sha256).digest()

    def _generate_validation_token(
        self,
        actor_id: UUID,
        file_checksum: str,
        source_format: str,
        total_rows: int,
    ) -> str:
        """Generate a cryptographically signed HMAC-SHA256 validation token."""
        now = int(time.time())
        payload = {
            "ver": TOKEN_VERSION,
            "purpose": TOKEN_PURPOSE,
            "sub": str(actor_id),
            "file_hash": file_checksum,
            "fmt": source_format,
            "rows": total_rows,
            "iat": now,
            "exp": now + TOKEN_EXPIRY_SECONDS,
            "jti": str(uuid4()),
        }
        payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        b64_payload = base64.urlsafe_b64encode(payload_bytes).decode("ascii").rstrip("=")

        key = self._get_signing_key()
        sig = hmac.new(key, b64_payload.encode("ascii"), hashlib.sha256).digest()
        b64_sig = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")

        return f"{b64_payload}.{b64_sig}"

    def verify_validation_token(
        self,
        token: str,
        actor_id: UUID,
        file_checksum: str,
        source_format: str,
        total_rows: int,
    ) -> dict[str, Any]:
        """Verify token signature, expiry, actor binding, checksum, format, and row count."""
        parts = token.strip().split(".")
        if len(parts) != 2:
            raise ValidationError("Validation token format is malformed.", detail="INVALID_TOKEN")

        b64_payload, b64_sig = parts

        # Verify signature in constant time
        key = self._get_signing_key()
        expected_sig = hmac.new(key, b64_payload.encode("ascii"), hashlib.sha256).digest()
        try:
            # Add back padding
            rem = len(b64_sig) % 4
            sig_padded = b64_sig + ("=" * (4 - rem) if rem else "")
            actual_sig = base64.urlsafe_b64decode(sig_padded)
        except Exception as err:
            raise ValidationError(
                "Validation token signature is invalid.", detail="INVALID_TOKEN_SIGNATURE"
            ) from err

        if not hmac.compare_digest(actual_sig, expected_sig):
            raise ValidationError(
                "Validation token signature is invalid.", detail="INVALID_TOKEN_SIGNATURE"
            )

        # Decode payload
        try:
            rem = len(b64_payload) % 4
            payload_padded = b64_payload + ("=" * (4 - rem) if rem else "")
            raw_payload = json.loads(base64.urlsafe_b64decode(payload_padded).decode("utf-8"))
        except Exception as err:
            raise ValidationError(
                "Validation token payload is corrupted.", detail="CORRUPTED_TOKEN"
            ) from err

        if not isinstance(raw_payload, dict):
            raise ValidationError(
                "Validation token payload is corrupted.", detail="CORRUPTED_TOKEN"
            )
        payload: dict[str, Any] = raw_payload

        # Assert token claims
        now = int(time.time())
        if payload.get("ver") != TOKEN_VERSION:
            raise ValidationError(
                "Validation token version mismatch.", detail="INVALID_TOKEN_VERSION"
            )
        if payload.get("purpose") != TOKEN_PURPOSE:
            raise ValidationError(
                "Validation token purpose mismatch.", detail="INVALID_TOKEN_PURPOSE"
            )
        if payload.get("exp", 0) <= now:
            raise ValidationError(
                "Validation token has expired. Please re-run validation.", detail="EXPIRED_TOKEN"
            )
        if payload.get("sub") != str(actor_id):
            raise ValidationError(
                "Validation token was issued to a different user.", detail="TOKEN_USER_MISMATCH"
            )
        if payload.get("file_hash") != file_checksum:
            raise ValidationError(
                "Uploaded file content does not match the validated file.",
                detail="FILE_HASH_MISMATCH",
            )
        if payload.get("fmt") != source_format:
            raise ValidationError(
                "Uploaded file format does not match validation token.", detail="FORMAT_MISMATCH"
            )
        if payload.get("rows") != total_rows:
            raise ValidationError(
                "Uploaded row count does not match validation token.", detail="ROW_COUNT_MISMATCH"
            )
        if not payload.get("jti"):
            raise ValidationError(
                "Validation token is missing required jti identifier.", detail="MALFORMED_TOKEN"
            )

        return payload

    # ── Commit Engine & Replay Prevention (Stage 4C) ───────────────────────────

    async def commit_import(
        self,
        raw_bytes: bytes,
        fmt: str,
        token: str,
        actor: User,
        effective_permissions: Collection[str] | None = None,
    ) -> ImportCommitResponse:
        """Atomic execution of bulk location import with single-use replay protection."""
        max_rows, _, code_mode, code_prefix = await self._get_import_settings()
        file_checksum = hashlib.sha256(raw_bytes).hexdigest()

        # 1. Reparse exact uploaded bytes
        rows, parse_issues = self.parse_file(raw_bytes, fmt, max_rows)
        if parse_issues:
            raise ValidationError(
                f"File contains {len(parse_issues)} parsing errors.",
                detail="PARSING_ERROR",
            )

        # 2. Verify token claims against parsed file state
        token_payload = self.verify_validation_token(
            token=token,
            actor_id=actor.id,
            file_checksum=file_checksum,
            source_format=fmt,
            total_rows=len(rows),
        )
        jti = token_payload["jti"]

        # 3. Advisory lock & Replay Protection
        # Derive deterministically signed 64-bit integer from jti
        lock_id = int.from_bytes(
            hashlib.sha256(jti.encode("utf-8")).digest()[:8], "big", signed=True
        )
        await self.session.execute(
            text("SELECT pg_advisory_xact_lock(:lock_id)"),
            {"lock_id": lock_id},
        )

        # Check if this token was already consumed
        check_stmt = text(
            "SELECT 1 FROM core.audit_logs "
            "WHERE event_code = 'LOCATION_IMPORT_COMMITTED' "
            "AND metadata->>'jti' = :jti LIMIT 1"
        )
        res = await self.session.execute(check_stmt, {"jti": jti})
        if res.scalar_one_or_none() is not None:
            raise ConflictError(
                "This validation token has already been consumed. Replay is forbidden.",
                detail="TOKEN_ALREADY_CONSUMED",
            )

        # 3.1 Acquire transaction-scoped shared hierarchy lock
        await acquire_hierarchy_shared_lock(self.session)

        # 4. Deterministic row locks on existing DB parents in ascending UUID order
        in_file_codes = {r.location_code.upper() for r in rows if r.location_code}
        db_parent_codes = {
            r.parent_code.upper()
            for r in rows
            if r.parent_code and r.parent_code.upper() not in in_file_codes
        }

        if db_parent_codes:
            stmt_parents = (
                select(Location)
                .where(func.upper(Location.location_code).in_(db_parent_codes))
                .order_by(Location.id.asc())
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            res_parents = await self.session.execute(stmt_parents)
            locked_parents = list(res_parents.scalars().all())

            # Explicitly refresh ORM objects under lock to ensure stale identity-map
            # attributes from previous validation queries are updated with freshly locked state.
            for parent_loc in locked_parents:
                await self.session.refresh(parent_loc)

            # Verify all referenced database parents were found and locked
            if len(locked_parents) < len(db_parent_codes):
                found_codes = {p.location_code.upper() for p in locked_parents}
                missing = db_parent_codes - found_codes
                raise ConflictError(
                    f"Referenced database parent location(s) not found: {missing}.",
                    detail="COMMIT_VALIDATION_CONFLICT",
                )

            # Revalidate parent ACTIVE status and user scope under acquired locks
            for parent_loc in locked_parents:
                if parent_loc.status != "ACTIVE":
                    raise ConflictError(
                        f"Parent location '{parent_loc.location_code}' is {parent_loc.status}. "
                        "Parent location must be ACTIVE.",
                        detail="COMMIT_VALIDATION_CONFLICT",
                    )
                in_scope = await self.repo.is_location_in_user_scope(actor.id, parent_loc.id)
                if not in_scope:
                    raise ConflictError(
                        f"Parent location '{parent_loc.location_code}' is outside actor's scope.",
                        detail="COMMIT_VALIDATION_CONFLICT",
                    )
        else:
            locked_parents: list[Location] = []

        # 5. Full Revalidation against locked, current database state
        errors, _, execution_order = await self.validate_import(
            rows=rows,
            actor=actor,
            effective_permissions=effective_permissions,
        )
        if errors:
            first_err = errors[0]
            raise ConflictError(
                "Validation failed during commit against current database state "
                f"(Row {first_err.row_number}: {first_err.message}).",
                detail="COMMIT_VALIDATION_CONFLICT",
            )

        # 6. Pre-fetch departments and types for fast instantiation
        all_type_codes = {r.type_code.upper() for r in rows}
        stmt_types = select(LocationType).where(func.upper(LocationType.code).in_(all_type_codes))
        res_types = await self.session.execute(stmt_types)
        types_by_code = {t.code.upper(): t for t in res_types.scalars().all()}

        all_dept_strings = {
            r.department.strip() for r in rows if r.department and r.department.strip()
        }
        dept_ids_by_string: dict[str, UUID] = {}
        if all_dept_strings:
            dept_strings_lower = [d.lower() for d in all_dept_strings]
            stmt_dept = select(Department).where(
                (func.lower(Department.department_code).in_(dept_strings_lower))
                | (func.lower(Department.name).in_(dept_strings_lower)),
                Department.status == "ACTIVE",
            )
            res_dept = await self.session.execute(stmt_dept)
            for d in res_dept.scalars().all():
                dept_ids_by_string[d.department_code.lower()] = d.id
                dept_ids_by_string[d.name.lower()] = d.id

        # Map of existing locked parents: code -> Location
        existing_parents_by_code = {p.location_code.upper(): p for p in locked_parents}

        # 7. Insertion in deterministic Topological Order
        batch_id = uuid4()
        audit_correlation_id = str(batch_id)
        created_locations_by_code: dict[str, Location] = {}
        root_count = 0
        child_count = 0

        # Sort rows based on topological execution_order
        rows_by_identifier: dict[str, ParsedRow] = {}
        for r in rows:
            ident = r.location_code.upper() if r.location_code else f"ROW_{r.row_number}"
            rows_by_identifier[ident] = r

        ordered_rows: list[ParsedRow] = []
        for ident in execution_order:
            if ident in rows_by_identifier:
                ordered_rows.append(rows_by_identifier[ident])

        # If any rows were not in execution_order (e.g. tie-breaker fallback), append them
        seen_row_numbers = {r.row_number for r in ordered_rows}
        for r in sorted(rows, key=lambda x: x.row_number):
            if r.row_number not in seen_row_numbers:
                ordered_rows.append(r)
                seen_row_numbers.add(r.row_number)

        try:
            for r in ordered_rows:
                # Code resolution
                if code_mode == "AUTO" and not r.location_code:
                    code = await self.repo.get_next_sequence_code(prefix=code_prefix)
                else:
                    code = r.location_code.strip().upper() if r.location_code else ""

                # Parent resolution
                parent_id: UUID | None = None
                if r.parent_code:
                    p_code = r.parent_code.upper()
                    if p_code in created_locations_by_code:
                        parent_id = created_locations_by_code[p_code].id
                    elif p_code in existing_parents_by_code:
                        parent_id = existing_parents_by_code[p_code].id

                if parent_id is None:
                    root_count += 1
                else:
                    child_count += 1

                loc_type = types_by_code[r.type_code.upper()]
                dept_id = None
                if r.department and r.department.strip():
                    dept_id = dept_ids_by_string.get(r.department.strip().lower())

                location = Location(
                    location_code=code,
                    name=r.name,
                    location_type_id=loc_type.id,
                    parent_location_id=parent_id,
                    status=r.status or "ACTIVE",
                    description=r.description,
                    address=r.address,
                    timezone=r.timezone,
                    department_id=dept_id,
                    barcode_value=r.barcode_value,
                    sort_order=0,
                    version=1,
                    created_by_user_id=actor.id,
                    updated_by_user_id=actor.id,
                )
                created = await self.repo.create_location(location)
                created_locations_by_code[code.upper()] = created

                # Per-location audit log
                await self.repo.record_audit_log(
                    event_code="LOCATION_CREATED",
                    actor_user_id=actor.id,
                    target_type="location",
                    target_id=created.id,
                    metadata={
                        "location_code": created.location_code,
                        "name": created.name,
                        "location_type_code": loc_type.code,
                        "parent_location_id": str(parent_id) if parent_id else None,
                        "import_batch_id": audit_correlation_id,
                    },
                )

            # 8. Single aggregate batch audit log
            await self.repo.record_audit_log(
                event_code="LOCATION_IMPORT_COMMITTED",
                actor_user_id=actor.id,
                target_type="location_import",
                target_id=batch_id,
                metadata={
                    "batch_id": str(batch_id),
                    "jti": jti,
                    "actor_user_id": str(actor.id),
                    "file_checksum": file_checksum,
                    "source_format": fmt,
                    "total_rows": len(rows),
                    "created_rows": len(created_locations_by_code),
                    "root_locations": root_count,
                    "child_locations": child_count,
                },
            )

            # Flush session to verify all constraints and triggers
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            orig_msg = str(getattr(exc, "orig", exc)).lower()
            if "uq_locations_location_code_lower" in orig_msg or "location_code" in orig_msg:
                raise ConflictError(
                    "Concurrent location code collision: another transaction committed "
                    "a conflicting location code.",
                    detail="CONCURRENT_LOCATION_CODE_CONFLICT",
                ) from exc
            if "uq_locations_barcode_value" in orig_msg or "barcode" in orig_msg:
                raise ConflictError(
                    "Concurrent barcode collision: another transaction committed "
                    "a conflicting barcode value.",
                    detail="CONCURRENT_BARCODE_CONFLICT",
                ) from exc
            raise ConflictError(
                "Concurrent database integrity conflict occurred during import commit.",
                detail="CONCURRENT_INTEGRITY_CONFLICT",
            ) from exc

        return ImportCommitResponse(
            import_batch_id=batch_id,
            total_rows=len(rows),
            created_locations=len(created_locations_by_code),
            root_locations=root_count,
            child_locations=child_count,
            source_format=fmt,  # type: ignore[arg-type]
            file_checksum=file_checksum,
            audit_correlation_id=audit_correlation_id,
        )
