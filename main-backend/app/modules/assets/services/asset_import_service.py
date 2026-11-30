"""Asset Bulk Import Service for CSV and XLSX files.

Provides:
- Blank and sample template generation (CSV and XLSX).
- Multi-format file parsing with size, row-count, formula-cell, and zip-bomb defenses.
- Multi-phase dry-run validation with batched entity resolution.
- Human-readable error and warning diagnostics.
- Cryptographically signed HMAC-SHA256 validation tokens (15-minute expiry).
- Atomic, idempotent single-transaction commit with advisory locking and replay protection.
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
import zlib
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID, uuid4

import openpyxl
from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ValidationError
from app.modules.assets.code_generator import generate_asset_code
from app.modules.assets.enums import AssetLevel, AssetStatus, CriticalityRating
from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_category import AssetCategory
from app.modules.assets.schemas.export_import import (
    AssetImportCommitResponse,
    AssetImportIssue,
    AssetImportRowDiagnostic,
    AssetImportValidationResponse,
)
from app.modules.identity.models import AuditLog, Department, OrganizationSetting
from app.modules.locations.models.location import Location
from app.modules.locations.repositories.location_repository import LocationRepository

MAX_IMPORT_ROWS = 1000
MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_UNCOMPRESSED_ZIP_BYTES = 25 * 1024 * 1024  # 25 MB
MAX_ZIP_ENTRIES = 100
TOKEN_PURPOSE = "asset_bulk_commit"
TOKEN_VERSION = 1
TOKEN_EXPIRY_SECONDS = 900  # 15 minutes

TEMPLATE_COLUMNS: list[tuple[str, str, bool, str]] = [
    ("name", "Asset Name", True, "Primary Air Compressor #1"),
    ("status", "Status", False, "Active"),
    ("asset_level", "Asset Level", False, "Equipment"),
    ("criticality", "Criticality", False, "High"),
    ("category_name", "Category Name", False, "Compressors & Pneumatics"),
    ("location_code", "Location Code", False, "LOC-BLD-01"),
    ("department_code", "Department Code", False, "MAINT-ENG"),
    ("parent_asset_code", "Parent Asset Code", False, ""),
    ("manufacturer", "Manufacturer", False, "Ingersoll Rand"),
    ("model", "Model Number", False, "Nirvana 75kW"),
    ("serial_number", "Serial Number", False, "IR-772910-X"),
    ("year_of_manufacture", "Year of Manufacture", False, "2021"),
    ("installation_date", "Installation Date", False, "2021-03-15"),
    ("commissioning_date", "Commissioning Date", False, "2021-04-01"),
    ("last_maintenance_date", "Last Maintenance Date", False, "2024-01-10"),
    ("next_maintenance_date", "Next Maintenance Date", False, "2024-07-10"),
    ("maintenance_type", "Maintenance Type", False, "Preventive"),
    ("planned_production_time_hours", "Planned Production Time (hours)", False, "160.00"),
    ("ideal_cycle_time_minutes", "Ideal Cycle Time (minutes)", False, "1.50"),
    ("design_capacity", "Design Capacity", False, "500.00"),
    ("capacity_unit", "Capacity Unit", False, "CFM"),
    ("description", "Description", False, "Variable-speed rotary screw air compressor"),
    (
        "technical_specifications",
        "Technical Specifications",
        False,
        "75 kW, 100 HP, 8.5 bar, 460V 3-phase",
    ),
]

HEADER_SYNONYMS: dict[str, str] = {
    "asset name": "name",
    "asset_name": "name",
    "name": "name",
    "status": "status",
    "asset level": "asset_level",
    "asset_level": "asset_level",
    "level": "asset_level",
    "criticality": "criticality",
    "criticality rating": "criticality",
    "criticality_rating": "criticality",
    "category name": "category_name",
    "category_name": "category_name",
    "category": "category_name",
    "location code": "location_code",
    "location_code": "location_code",
    "location": "location_code",
    "department code": "department_code",
    "department_code": "department_code",
    "department name": "department_code",
    "department_name": "department_code",
    "department": "department_code",
    "parent asset code": "parent_asset_code",
    "parent_asset_code": "parent_asset_code",
    "parent asset": "parent_asset_code",
    "parent_code": "parent_asset_code",
    "parent": "parent_asset_code",
    "manufacturer": "manufacturer",
    "model number": "model",
    "model_number": "model",
    "model": "model",
    "serial number": "serial_number",
    "serial_number": "serial_number",
    "serial": "serial_number",
    "year of manufacture": "year_of_manufacture",
    "year_of_manufacture": "year_of_manufacture",
    "year": "year_of_manufacture",
    "installation date": "installation_date",
    "installation_date": "installation_date",
    "commissioning date": "commissioning_date",
    "commissioning_date": "commissioning_date",
    "last maintenance date": "last_maintenance_date",
    "last_maintenance_date": "last_maintenance_date",
    "next maintenance date": "next_maintenance_date",
    "next_maintenance_date": "next_maintenance_date",
    "maintenance type": "maintenance_type",
    "maintenance_type": "maintenance_type",
    "planned production time (hours)": "planned_production_time_hours",
    "planned production time": "planned_production_time_hours",
    "planned_production_time_hours": "planned_production_time_hours",
    "planned_production_time": "planned_production_time_hours",
    "ideal cycle time (minutes)": "ideal_cycle_time_minutes",
    "ideal cycle time": "ideal_cycle_time_minutes",
    "ideal_cycle_time_minutes": "ideal_cycle_time_minutes",
    "ideal_cycle_time": "ideal_cycle_time_minutes",
    "design capacity": "design_capacity",
    "design_capacity": "design_capacity",
    "capacity unit": "capacity_unit",
    "capacity_unit": "capacity_unit",
    "description": "description",
    "technical specifications": "technical_specifications",
    "technical_specifications": "technical_specifications",
    "specifications": "technical_specifications",
}


class AssetImportService:
    """Service orchestrating bulk asset upload, validation, and atomic commit."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.location_repo = LocationRepository(session)

    # ── Template Generation ────────────────────────────────────────────────────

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
                f"maintops_asset_import_sample_{timestamp}.csv"
                if sample
                else f"maintops_asset_import_template_{timestamp}.csv"
            )
            return content, media_type, filename

        # Excel format (openpyxl)
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Asset Import"
        ws.append(headers)

        if sample:
            sample_row = [col[3] for col in TEMPLATE_COLUMNS]
            ws.append(sample_row)

        output_bytes = io.BytesIO()
        wb.save(output_bytes)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        filename = (
            f"maintops_asset_import_sample_{timestamp}.xlsx"
            if sample
            else f"maintops_asset_import_template_{timestamp}.xlsx"
        )
        return output_bytes.getvalue(), media_type, filename

    # ── Upload Parsing & Validation ───────────────────────────────────────────

    def parse_upload_file(
        self, raw_bytes: bytes, filename: str
    ) -> tuple[list[dict[str, Any]], str]:
        """Parse raw CSV or XLSX bytes into normalized row dictionaries.

        Validates:
        - Max file size (5 MB).
        - XLSX decompressed ratio / entry count.
        - Formula cells rejection.
        - Duplicate and missing required headers.
        - Max row limit (1,000 data rows).
        """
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
        """Parse CSV content with UTF-8 BOM, encoding fallbacks, and duplicate header checks."""
        # Clean null bytes
        cleaned_bytes = raw_bytes.replace(b"\x00", b"")

        # Decode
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

        # Read header row
        header_row: list[str] | None = None
        for row in reader:
            if any(cell.strip() for cell in row):
                header_row = [cell.strip() for cell in row]
                break

        if not header_row:
            raise ValidationError("CSV file contains no header row.", detail="EMPTY_FILE")

        # Check duplicate headers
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

        if "name" not in normalized_headers:
            raise ValidationError(
                "Required column 'Asset Name' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )

        # Parse data rows
        parsed_rows: list[dict[str, Any]] = []
        row_idx = 1  # 1-based, header was row 1
        for row in reader:
            row_idx += 1
            if not any(cell.strip() for cell in row):
                continue  # skip completely blank rows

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
        """Parse XLSX workbook safely checking for zip bombs, formulas, and headers."""
        # 1. Zip bomb inspection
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

        # 2. Openpyxl workbook inspection
        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), data_only=False)
        ws = wb.active
        if ws is None:
            raise ValidationError("XLSX workbook has no active sheet.", detail="EMPTY_FILE")

        rows_iter = ws.iter_rows(values_only=False)
        header_cells = next(rows_iter, None)
        if not header_cells:
            raise ValidationError("XLSX sheet has no header row.", detail="EMPTY_FILE")

        # Check duplicate headers & map synonyms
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

        if "name" not in normalized_headers:
            raise ValidationError(
                "Required column 'Asset Name' is missing from header row.",
                detail="MISSING_REQUIRED_HEADER",
            )

        # Parse data rows
        parsed_rows: list[dict[str, Any]] = []
        row_idx = 1
        for cell_row in rows_iter:
            row_idx += 1
            # Check if entire row is empty
            has_value = any(c.value is not None and str(c.value).strip() != "" for c in cell_row)
            if not has_value:
                continue

            row_data: dict[str, Any] = {"_row_number": row_idx}
            for col_idx, cell in enumerate(cell_row):
                # Reject formula cells
                if cell.data_type == "f" or (
                    isinstance(cell.value, str) and cell.value.startswith("=")
                ):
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
                        elif isinstance(val, (date, datetime)):
                            row_data[key] = val.strftime("%Y-%m-%d")
                        else:
                            s = str(val).strip()
                            row_data[key] = s if s else None

            parsed_rows.append(row_data)

        return parsed_rows

    # ── Dry-Run Validation Pipeline ───────────────────────────────────────────

    async def validate_import(
        self,
        organization_id: UUID,
        user_id: UUID,
        raw_bytes: bytes,
        filename: str,
    ) -> AssetImportValidationResponse:
        """Execute complete non-mutating validation and issue signed token if valid."""
        file_checksum = hashlib.sha256(raw_bytes).hexdigest()
        rows, fmt = self.parse_upload_file(raw_bytes, filename)

        # Fetch org settings & user location scope
        cfg_stmt = select(OrganizationSetting).where(
            OrganizationSetting.organization_id == organization_id
        )
        cfg_res = await self.session.execute(cfg_stmt)
        cfg = cfg_res.scalar_one_or_none()
        mandatory_site = cfg.mandatory_site_for_assets if cfg else False
        only_leaf = cfg.only_allow_leaf_locations if cfg else False
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)

        # Batched reference lookups
        categories_map = await self._batch_lookup_categories(organization_id, rows)
        locations_map = await self._batch_lookup_locations(organization_id, rows)
        dept_codes_map, dept_names_map, dept_ambiguous_names = await self._batch_lookup_departments(
            organization_id, rows
        )
        parents_map = await self._batch_lookup_parents(organization_id, rows)

        # Batch duplicate checks
        existing_serials = await self._batch_lookup_existing_serials(organization_id, rows)
        existing_names = await self._batch_lookup_existing_names(organization_id, rows)

        # Track intra-batch serial duplicates
        batch_serial_counts: dict[str, int] = {}
        for r in rows:
            s = r.get("serial_number")
            if s:
                norm_s = s.strip().upper()
                batch_serial_counts[norm_s] = batch_serial_counts.get(norm_s, 0) + 1

        diagnostics: list[AssetImportRowDiagnostic] = []
        validated_clean_rows: list[dict[str, Any]] = []
        valid_count = 0
        warning_count = 0
        error_count = 0

        for r in rows:
            row_num = r["_row_number"]
            row_errors: list[AssetImportIssue] = []
            row_warnings: list[AssetImportIssue] = []
            clean_row: dict[str, Any] = {}

            # 1. Asset Name (Required)
            name = r.get("name")
            if not name or not str(name).strip():
                row_errors.append(
                    AssetImportIssue(
                        field="Asset Name",
                        message="Asset Name is required and cannot be empty.",
                        code="REQUIRED_FIELD_MISSING",
                    )
                )
            elif len(str(name).strip()) > 180:
                row_errors.append(
                    AssetImportIssue(
                        field="Asset Name",
                        message="Asset Name exceeds maximum allowed length of 180 characters.",
                        code="MAX_LENGTH_EXCEEDED",
                    )
                )
            else:
                clean_row["name"] = str(name).strip()

            # 2. Status (Default: ACTIVE)
            raw_status = r.get("status")
            if not raw_status:
                clean_row["status"] = AssetStatus.ACTIVE.value
            else:
                norm_status = str(raw_status).strip().upper().replace(" ", "_")
                if norm_status in [s.value for s in AssetStatus]:
                    clean_row["status"] = norm_status
                else:
                    row_errors.append(
                        AssetImportIssue(
                            field="Status",
                            message=f"Invalid Status '{raw_status}'. Permitted: Active, Inactive, Under Maintenance, Decommissioned.",
                            code="INVALID_STATUS",
                        )
                    )

            # 3. Asset Level (Default: UNASSIGNED)
            raw_level = r.get("asset_level")
            if not raw_level:
                clean_row["asset_level"] = AssetLevel.UNASSIGNED.value
            else:
                norm_level = str(raw_level).strip().upper()
                if norm_level in [lvl.value for lvl in AssetLevel]:
                    clean_row["asset_level"] = norm_level
                else:
                    row_errors.append(
                        AssetImportIssue(
                            field="Asset Level",
                            message=f"Invalid Asset Level '{raw_level}'. Permitted: Unassigned, Component, Equipment, Station, Line, Area, Plant.",
                            code="INVALID_ASSET_LEVEL",
                        )
                    )

            # 4. Criticality (Optional)
            raw_crit = r.get("criticality")
            if not raw_crit:
                clean_row["criticality_rating"] = None
            else:
                norm_crit = str(raw_crit).strip().upper()
                if norm_crit in [c.value for c in CriticalityRating]:
                    clean_row["criticality_rating"] = norm_crit
                else:
                    row_errors.append(
                        AssetImportIssue(
                            field="Criticality",
                            message=f"Invalid Criticality '{raw_crit}'. Permitted: Low, Medium, High, Critical (or blank).",
                            code="INVALID_CRITICALITY",
                        )
                    )

            # 5. Category Resolution
            cat_name = r.get("category_name")
            if not cat_name or str(cat_name).strip().lower() == "unassigned":
                clean_row["category_id"] = None
            else:
                norm_cat = str(cat_name).strip().lower()
                cat_match = categories_map.get(norm_cat)
                if cat_match:
                    clean_row["category_id"] = str(cat_match.id)
                else:
                    row_errors.append(
                        AssetImportIssue(
                            field="Category Name",
                            message=f"Asset category '{cat_name}' does not exist or is inactive/archived.",
                            code="CATEGORY_NOT_FOUND",
                        )
                    )

            # 6. Location Resolution & Policies
            loc_code = r.get("location_code")
            if not loc_code:
                if mandatory_site:
                    row_errors.append(
                        AssetImportIssue(
                            field="Location Code",
                            message="Location assignment is mandatory by organization policy.",
                            code="LOCATION_REQUIRED",
                        )
                    )
                clean_row["location_id"] = None
            else:
                norm_loc = str(loc_code).strip().upper()
                loc_match = locations_map.get(norm_loc)
                if not loc_match:
                    row_errors.append(
                        AssetImportIssue(
                            field="Location Code",
                            message=f"Location with code '{loc_code}' was not found.",
                            code="LOCATION_NOT_FOUND",
                        )
                    )
                else:
                    # Check caller scope
                    if scoped_ids is not None and loc_match.id not in scoped_ids:
                        row_errors.append(
                            AssetImportIssue(
                                field="Location Code",
                                message=f"Location '{loc_code}' is outside your permitted location scope.",
                                code="LOCATION_OUT_OF_SCOPE",
                            )
                        )
                    elif loc_match.status != "ACTIVE":
                        row_errors.append(
                            AssetImportIssue(
                                field="Location Code",
                                message=f"Location '{loc_code}' is {loc_match.status.lower()} and cannot accept asset assignment.",
                                code="LOCATION_INACTIVE",
                            )
                        )
                    elif only_leaf and loc_match.has_active_children:
                        row_errors.append(
                            AssetImportIssue(
                                field="Location Code",
                                message=f"Location '{loc_code}' has child locations and cannot accept assets under leaf-only policy.",
                                code="LOCATION_NOT_LEAF",
                            )
                        )
                    else:
                        clean_row["location_id"] = str(loc_match.id)

            # 7. Department Resolution
            dept_code = r.get("department_code")
            if not dept_code:
                clean_row["department_id"] = None
            else:
                norm_dept = str(dept_code).strip().upper()
                if norm_dept in dept_codes_map:
                    clean_row["department_id"] = str(dept_codes_map[norm_dept].id)
                elif norm_dept in dept_ambiguous_names:
                    row_errors.append(
                        AssetImportIssue(
                            field="Department Code",
                            message=(
                                f"Department reference '{dept_code}' is ambiguous "
                                "(matches multiple departments by name). Please specify the Department Code."
                            ),
                            code="AMBIGUOUS_DEPARTMENT",
                        )
                    )
                elif norm_dept in dept_names_map:
                    clean_row["department_id"] = str(dept_names_map[norm_dept].id)
                else:
                    row_errors.append(
                        AssetImportIssue(
                            field="Department Code",
                            message=f"Department with code/name '{dept_code}' was not found.",
                            code="DEPARTMENT_NOT_FOUND",
                        )
                    )

            # 8. Parent Asset Resolution
            parent_code = r.get("parent_asset_code")
            if not parent_code:
                clean_row["parent_asset_id"] = None
            else:
                norm_parent = str(parent_code).strip().upper()
                parent_match = parents_map.get(norm_parent)
                if not parent_match:
                    row_errors.append(
                        AssetImportIssue(
                            field="Parent Asset Code",
                            message=(
                                f"Parent asset '{parent_code}' was not found in committed assets. "
                                "Note: intra-file parent references are not supported; please import parent assets first."
                            ),
                            code="PARENT_ASSET_NOT_FOUND",
                        )
                    )
                elif parent_match.archived_at is not None:
                    row_errors.append(
                        AssetImportIssue(
                            field="Parent Asset Code",
                            message=f"Parent asset '{parent_code}' is archived and cannot be assigned as parent.",
                            code="PARENT_ASSET_ARCHIVED",
                        )
                    )
                else:
                    clean_row["parent_asset_id"] = str(parent_match.id)

            # 9. Dates
            for date_field in (
                "installation_date",
                "commissioning_date",
                "last_maintenance_date",
                "next_maintenance_date",
            ):
                raw_d = r.get(date_field)
                if raw_d:
                    try:
                        parsed_d = datetime.strptime(str(raw_d).strip(), "%Y-%m-%d").date()
                        clean_row[date_field] = parsed_d.isoformat()
                    except ValueError:
                        row_errors.append(
                            AssetImportIssue(
                                field=date_field.replace("_", " ").title(),
                                message=f"Invalid date format '{raw_d}'. Expected YYYY-MM-DD.",
                                code="INVALID_DATE_FORMAT",
                            )
                        )
                else:
                    clean_row[date_field] = None

            # 10. Year of Manufacture
            raw_year = r.get("year_of_manufacture")
            if raw_year:
                try:
                    y = int(str(raw_year).strip())
                    current_year = datetime.now(timezone.utc).year
                    if 1900 <= y <= current_year + 1:
                        clean_row["year_of_manufacture"] = y
                    else:
                        row_errors.append(
                            AssetImportIssue(
                                field="Year of Manufacture",
                                message=f"Year of manufacture '{y}' must be between 1900 and {current_year + 1}.",
                                code="INVALID_YEAR",
                            )
                        )
                except ValueError:
                    row_errors.append(
                        AssetImportIssue(
                            field="Year of Manufacture",
                            message=f"Invalid year value '{raw_year}'.",
                            code="INVALID_YEAR",
                        )
                    )
            else:
                clean_row["year_of_manufacture"] = None

            # 11. Numeric Metrics
            for num_field, max_val in (
                ("planned_production_time_hours", Decimal("99999999.99")),
                ("ideal_cycle_time_minutes", Decimal("99999999.99")),
                ("design_capacity", Decimal("9999999999.99")),
            ):
                raw_num = r.get(num_field)
                if raw_num:
                    try:
                        d = Decimal(str(raw_num).strip())
                        if d < 0 or d > max_val:
                            row_errors.append(
                                AssetImportIssue(
                                    field=num_field.replace("_", " ").title(),
                                    message=f"Value must be between 0 and {max_val}.",
                                    code="OUT_OF_RANGE",
                                )
                            )
                        else:
                            clean_row[num_field] = str(d)
                    except (InvalidOperation, ValueError):
                        row_errors.append(
                            AssetImportIssue(
                                field=num_field.replace("_", " ").title(),
                                message=f"Invalid numeric value '{raw_num}'.",
                                code="INVALID_NUMBER",
                            )
                        )
                else:
                    clean_row[num_field] = None

            # Capacity unit constraint
            cap_unit = r.get("capacity_unit")
            if clean_row.get("design_capacity") is not None:
                if not cap_unit or not str(cap_unit).strip():
                    row_errors.append(
                        AssetImportIssue(
                            field="Capacity Unit",
                            message="Capacity Unit is required when Design Capacity is provided.",
                            code="CAPACITY_UNIT_REQUIRED",
                        )
                    )
            clean_row["capacity_unit"] = str(cap_unit).strip() if cap_unit else None

            # 12. Text Fields & Lengths
            for text_field, limit in (
                ("manufacturer", 120),
                ("model", 120),
                ("serial_number", 120),
                ("maintenance_type", 50),
                ("capacity_unit", 40),
                ("description", 2000),
                ("technical_specifications", 5000),
            ):
                raw_txt = r.get(text_field)
                if raw_txt:
                    s_txt = str(raw_txt).strip()
                    if len(s_txt) > limit:
                        row_errors.append(
                            AssetImportIssue(
                                field=text_field.replace("_", " ").title(),
                                message=f"Exceeds maximum character limit of {limit}.",
                                code="MAX_LENGTH_EXCEEDED",
                            )
                        )
                    clean_row[text_field] = s_txt
                else:
                    clean_row[text_field] = None

            # 13. Warnings (Duplicates)
            serial = clean_row.get("serial_number")
            if serial:
                norm_s = serial.upper()
                if batch_serial_counts.get(norm_s, 0) > 1:
                    row_warnings.append(
                        AssetImportIssue(
                            field="Serial Number",
                            message=f"Serial number '{serial}' appears multiple times within this import file.",
                            code="DUPLICATE_SERIAL_IN_BATCH",
                        )
                    )
                if norm_s in existing_serials:
                    row_warnings.append(
                        AssetImportIssue(
                            field="Serial Number",
                            message=f"Serial number '{serial}' already exists on another asset in your organization.",
                            code="DUPLICATE_SERIAL_IN_DB",
                        )
                    )

            if clean_row.get("name"):
                name_key = (
                    clean_row["name"].lower(),
                    clean_row.get("location_id"),
                    clean_row.get("department_id"),
                )
                if name_key in existing_names:
                    row_warnings.append(
                        AssetImportIssue(
                            field="Asset Name",
                            message=f"An asset named '{clean_row['name']}' already exists at the same location/department.",
                            code="POTENTIAL_DUPLICATE_NAME",
                        )
                    )

            # Classify row status
            if row_errors:
                status = "ERROR"
                error_count += 1
            elif row_warnings:
                status = "WARNING"
                warning_count += 1
                valid_count += 1
            else:
                status = "VALID"
                valid_count += 1

            diagnostics.append(
                AssetImportRowDiagnostic(
                    row_number=row_num,
                    status=status,
                    asset_name=clean_row.get("name"),
                    data={k: v for k, v in r.items() if not k.startswith("_")},
                    errors=row_errors,
                    warnings=row_warnings,
                )
            )
            if not row_errors:
                validated_clean_rows.append(clean_row)

        total_rows = len(rows)
        can_commit = (error_count == 0) and (total_rows > 0)

        token_str: str | None = None
        expires_at: datetime | None = None
        if can_commit:
            now_ts = int(time.time())
            token_str = self._generate_validation_token(
                user_id=user_id,
                organization_id=organization_id,
                file_checksum=file_checksum,
                source_format=fmt,
                total_rows=total_rows,
                clean_rows=validated_clean_rows,
                issued_at=now_ts,
            )
            expires_at = datetime.fromtimestamp(now_ts + TOKEN_EXPIRY_SECONDS, tz=timezone.utc)

        return AssetImportValidationResponse(
            filename=filename,
            file_checksum=file_checksum,
            source_format=fmt,
            total_rows=total_rows,
            valid_rows=valid_count,
            warning_rows=warning_count,
            error_rows=error_count,
            can_commit=can_commit,
            validation_token=token_str,
            expires_at=expires_at,
            rows=diagnostics,
        )

    # ── Token Generation, Verification & Replay Protection ─────────────────────

    def _get_signing_key(self) -> bytes:
        """Derive an isolated HMAC-SHA256 key from server settings."""
        settings = get_settings()
        secret = settings.jwt_secret
        return hmac.new(
            secret.encode("utf-8"), b"maintops_asset_bulk_commit", hashlib.sha256
        ).digest()

    def _generate_validation_token(
        self,
        user_id: UUID,
        organization_id: UUID,
        file_checksum: str,
        source_format: str,
        total_rows: int,
        clean_rows: list[dict[str, Any]],
        issued_at: int,
    ) -> str:
        """Sign and compress validated asset rows into a tamper-proof validation token."""
        json_bytes = json.dumps(clean_rows, separators=(",", ":"), sort_keys=True).encode("utf-8")
        rows_digest = hashlib.sha256(json_bytes).hexdigest()
        compressed_rows = zlib.compress(json_bytes, level=9)
        b64_rows = base64.urlsafe_b64encode(compressed_rows).decode("ascii")

        payload = {
            "ver": TOKEN_VERSION,
            "purpose": TOKEN_PURPOSE,
            "sub": str(user_id),
            "org_id": str(organization_id),
            "file_hash": file_checksum,
            "fmt": source_format,
            "rows_count": total_rows,
            "rows_digest": rows_digest,
            "iat": issued_at,
            "exp": issued_at + TOKEN_EXPIRY_SECONDS,
            "jti": str(uuid4()),
            "data": b64_rows,
        }

        payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        b64_payload = base64.urlsafe_b64encode(payload_bytes).decode("ascii").rstrip("=")

        signing_key = self._get_signing_key()
        sig = hmac.new(signing_key, b64_payload.encode("ascii"), hashlib.sha256).digest()
        b64_sig = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")

        return f"{b64_payload}.{b64_sig}"

    def verify_validation_token(
        self,
        token: str,
        user_id: UUID,
        organization_id: UUID,
        check_expiry: bool = True,
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        """Verify HMAC signature, expiration, user/org binding, and extract rows."""
        parts = token.strip().split(".")
        if len(parts) != 2:
            raise ValidationError("Malformed validation token structure.", detail="INVALID_TOKEN")

        b64_payload, b64_sig = parts[0], parts[1]

        # Verify HMAC signature with constant-time comparison
        signing_key = self._get_signing_key()
        expected_sig = hmac.new(signing_key, b64_payload.encode("ascii"), hashlib.sha256).digest()
        b64_expected_sig = base64.urlsafe_b64encode(expected_sig).decode("ascii").rstrip("=")

        if not hmac.compare_digest(b64_sig, b64_expected_sig):
            raise ValidationError(
                "Invalid validation token signature or tampered token.",
                detail="TOKEN_SIGNATURE_MISMATCH",
            )

        # Decode payload
        try:
            padded_payload = b64_payload + "=" * (-len(b64_payload) % 4)
            payload_bytes = base64.urlsafe_b64decode(padded_payload)
            payload: dict[str, Any] = json.loads(payload_bytes)
        except Exception as e:
            raise ValidationError("Failed to parse token payload.", detail="INVALID_TOKEN") from e

        # Expiry check (enforced unless deferred for idempotent replay lookup)
        if check_expiry:
            now = int(time.time())
            if payload.get("exp", 0) < now:
                raise ValidationError(
                    "Validation token has expired. Please re-validate the file.",
                    detail="TOKEN_EXPIRED",
                )

        # Identity & Scope checks
        if payload.get("ver") != TOKEN_VERSION or payload.get("purpose") != TOKEN_PURPOSE:
            raise ValidationError(
                "Incompatible validation token version or purpose.", detail="INVALID_TOKEN"
            )
        if payload.get("sub") != str(user_id):
            raise ValidationError(
                "Validation token belongs to a different user.", detail="TOKEN_USER_MISMATCH"
            )
        if payload.get("org_id") != str(organization_id):
            raise ValidationError(
                "Validation token belongs to a different organization.", detail="TOKEN_ORG_MISMATCH"
            )

        # Decompress rows
        try:
            b64_rows = payload["data"]
            padded_rows = b64_rows + "=" * (-len(b64_rows) % 4)
            compressed_bytes = base64.urlsafe_b64decode(padded_rows)
            json_bytes = zlib.decompress(compressed_bytes)

            # Verify integrity digest
            computed_digest = hashlib.sha256(json_bytes).hexdigest()
            if not hmac.compare_digest(computed_digest, payload.get("rows_digest", "")):
                raise ValidationError("Token row payload digest mismatch.", detail="TOKEN_CORRUPT")

            clean_rows: list[dict[str, Any]] = json.loads(json_bytes)
        except Exception as e:
            if isinstance(e, ValidationError):
                raise
            raise ValidationError(
                "Failed to unpack validated rows from token.", detail="INVALID_TOKEN"
            ) from e

        return payload, clean_rows

    # ── Atomic Batch Commit ───────────────────────────────────────────────────

    async def commit_import(
        self,
        organization_id: UUID,
        user_id: UUID,
        validation_token: str,
    ) -> AssetImportCommitResponse:
        """Atomically commit a validated asset batch using single-use replay protection."""
        payload, rows = self.verify_validation_token(
            validation_token, user_id, organization_id, check_expiry=False
        )
        jti = payload["jti"]

        # Advisory Transaction Lock derived deterministically from jti
        lock_id = int.from_bytes(
            hashlib.sha256(jti.encode("utf-8")).digest()[:8], "big", signed=True
        )
        await self.session.execute(
            text("SELECT pg_advisory_xact_lock(:lock_id)"), {"lock_id": lock_id}
        )

        # Replay Check against core.audit_logs
        check_stmt = text(
            "SELECT metadata FROM core.audit_logs "
            "WHERE event_code = 'ASSET_IMPORT_COMMITTED' "
            "AND metadata->>'jti' = :jti LIMIT 1"
        )
        res = await self.session.execute(check_stmt, {"jti": jti})
        existing_log = res.scalar_one_or_none()
        if existing_log is not None:
            # Replay detected: return original recorded result idempotently (even if token has since expired)
            meta = existing_log if isinstance(existing_log, dict) else json.loads(existing_log)
            return AssetImportCommitResponse(
                imported_count=int(meta.get("imported_count", 0)),
                asset_codes=list(meta.get("asset_codes", [])),
                audit_correlation_id=str(meta.get("batch_id", "")),
                already_committed=True,
                message="This validation token was already committed. Returning original result.",
            )

        # Enforce expiry for new uncommitted batches
        now = int(time.time())
        if payload.get("exp", 0) < now:
            raise ValidationError(
                "Validation token has expired. Please re-validate the file.",
                detail="TOKEN_EXPIRED",
            )

        # Re-check current authorization / organization state
        user_loc_scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)

        # Re-verify referenced entities in DB to guard against concurrent deletions
        await self._revalidate_commit_references(organization_id, user_loc_scoped_ids, rows)

        # Create assets and generate sequential asset codes
        batch_id = uuid4()
        created_codes: list[str] = []

        try:
            for r in rows:
                code = await generate_asset_code(self.session)
                created_codes.append(code)

                asset = Asset(
                    organization_id=organization_id,
                    asset_code=code,
                    name=r["name"],
                    description=r.get("description"),
                    category_id=UUID(r["category_id"]) if r.get("category_id") else None,
                    asset_level=r.get("asset_level", AssetLevel.UNASSIGNED.value),
                    status=r.get("status", AssetStatus.ACTIVE.value),
                    technical_specifications=r.get("technical_specifications"),
                    manufacturer=r.get("manufacturer"),
                    model=r.get("model"),
                    serial_number=r.get("serial_number"),
                    year_of_manufacture=r.get("year_of_manufacture"),
                    criticality_rating=r.get("criticality_rating"),
                    installation_date=(
                        datetime.strptime(r["installation_date"], "%Y-%m-%d").date()
                        if r.get("installation_date")
                        else None
                    ),
                    commissioning_date=(
                        datetime.strptime(r["commissioning_date"], "%Y-%m-%d").date()
                        if r.get("commissioning_date")
                        else None
                    ),
                    last_maintenance_date=(
                        datetime.strptime(r["last_maintenance_date"], "%Y-%m-%d").date()
                        if r.get("last_maintenance_date")
                        else None
                    ),
                    next_maintenance_date=(
                        datetime.strptime(r["next_maintenance_date"], "%Y-%m-%d").date()
                        if r.get("next_maintenance_date")
                        else None
                    ),
                    maintenance_type=r.get("maintenance_type"),
                    planned_production_time_hours=(
                        Decimal(r["planned_production_time_hours"])
                        if r.get("planned_production_time_hours") is not None
                        else None
                    ),
                    ideal_cycle_time_minutes=(
                        Decimal(r["ideal_cycle_time_minutes"])
                        if r.get("ideal_cycle_time_minutes") is not None
                        else None
                    ),
                    design_capacity=(
                        Decimal(r["design_capacity"])
                        if r.get("design_capacity") is not None
                        else None
                    ),
                    capacity_unit=r.get("capacity_unit"),
                    parent_asset_id=UUID(r["parent_asset_id"])
                    if r.get("parent_asset_id")
                    else None,
                    location_id=UUID(r["location_id"]) if r.get("location_id") else None,
                    department_id=UUID(r["department_id"]) if r.get("department_id") else None,
                    created_by_user_id=user_id,
                    updated_by_user_id=user_id,
                )
                self.session.add(asset)

            # Record batch audit trail in the same transaction
            audit_entry = AuditLog(
                event_code="ASSET_IMPORT_COMMITTED",
                actor_user_id=user_id,
                target_type="asset",
                metadata_={
                    "jti": jti,
                    "batch_id": str(batch_id),
                    "imported_count": len(created_codes),
                    "asset_codes": created_codes,
                    "organization_id": str(organization_id),
                    "file_hash": payload.get("file_hash"),
                    "total_rows": payload.get("rows_count"),
                },
            )
            self.session.add(audit_entry)

            # Commit the single batch transaction
            await self.session.commit()

        except Exception as e:
            await self.session.rollback()
            raise ValidationError(
                f"Failed to commit asset import batch: {e!s}",
                detail="IMPORT_COMMIT_FAILED",
            ) from e

        return AssetImportCommitResponse(
            imported_count=len(created_codes),
            asset_codes=created_codes,
            audit_correlation_id=str(batch_id),
            already_committed=False,
            message=f"Successfully imported {len(created_codes)} assets.",
        )

    async def _revalidate_commit_references(
        self,
        organization_id: UUID,
        scoped_ids: set[UUID] | None,
        rows: list[dict[str, Any]],
    ) -> None:
        """Ensure categories, locations, and parents referenced in token still exist and are valid."""
        cat_ids = {UUID(r["category_id"]) for r in rows if r.get("category_id")}
        if cat_ids:
            cat_stmt = select(AssetCategory.id).where(
                AssetCategory.id.in_(cat_ids),
                AssetCategory.organization_id == organization_id,
                AssetCategory.is_active,
                AssetCategory.archived_at.is_(None),
            )
            res = await self.session.execute(cat_stmt)
            found_cats = set(res.scalars().all())
            if len(found_cats) != len(cat_ids):
                raise ValidationError(
                    "One or more referenced asset categories have been archived or deleted since validation.",
                    detail="STALE_VALIDATION_TOKEN",
                )

        loc_ids = {UUID(r["location_id"]) for r in rows if r.get("location_id")}
        if loc_ids:
            loc_stmt = select(Location).where(
                Location.id.in_(loc_ids),
                Location.status == "ACTIVE",
            )
            res = await self.session.execute(loc_stmt)
            found_locs = {loc.id: loc for loc in res.scalars().all()}
            if len(found_locs) != len(loc_ids):
                raise ValidationError(
                    "One or more referenced locations have become inactive or were deleted since validation.",
                    detail="STALE_VALIDATION_TOKEN",
                )
            if scoped_ids is not None:
                for lid in loc_ids:
                    if lid not in scoped_ids:
                        raise ValidationError(
                            "One or more referenced locations are outside your permitted location scope.",
                            detail="LOCATION_OUT_OF_SCOPE",
                        )

        parent_ids = {UUID(r["parent_asset_id"]) for r in rows if r.get("parent_asset_id")}
        if parent_ids:
            p_stmt = select(Asset.id).where(
                Asset.id.in_(parent_ids),
                Asset.organization_id == organization_id,
                Asset.archived_at.is_(None),
            )
            res = await self.session.execute(p_stmt)
            found_parents = set(res.scalars().all())
            if len(found_parents) != len(parent_ids):
                raise ValidationError(
                    "One or more referenced parent assets have been archived or deleted since validation.",
                    detail="STALE_VALIDATION_TOKEN",
                )

    # ── Helpers for Batched Reference Resolution ──────────────────────────────

    async def _batch_lookup_categories(
        self, organization_id: UUID, rows: list[dict[str, Any]]
    ) -> dict[str, AssetCategory]:
        """Fetch categories by lowercase name."""
        names = {
            str(r["category_name"]).strip().lower()
            for r in rows
            if r.get("category_name") and str(r["category_name"]).strip().lower() != "unassigned"
        }
        if not names:
            return {}

        stmt = select(AssetCategory).where(
            AssetCategory.organization_id == organization_id,
            AssetCategory.is_active,
            AssetCategory.archived_at.is_(None),
            func.lower(AssetCategory.name).in_(names),
        )
        res = await self.session.execute(stmt)
        return {cat.name.lower(): cat for cat in res.scalars().all()}

    async def _batch_lookup_locations(
        self, organization_id: UUID, rows: list[dict[str, Any]]
    ) -> dict[str, Any]:
        """Fetch locations by uppercase code with child count info."""
        codes = {
            str(r["location_code"]).strip().upper()
            for r in rows
            if r.get("location_code") and str(r["location_code"]).strip()
        }
        if not codes:
            return {}

        stmt = select(Location).where(
            func.upper(Location.location_code).in_(codes),
        )
        res = await self.session.execute(stmt)
        locs = list(res.scalars().all())

        if not locs:
            return {}

        # Query active child counts for leaf-only checking
        loc_ids = [loc.id for loc in locs]
        child_stmt = (
            select(Location.parent_location_id, func.count(Location.id))
            .where(
                Location.parent_location_id.in_(loc_ids),
                Location.status != "ARCHIVED",
            )
            .group_by(Location.parent_location_id)
        )
        child_res = await self.session.execute(child_stmt)
        child_counts = dict(child_res.all())

        loc_map: dict[str, Any] = {}
        for loc in locs:
            loc.has_active_children = child_counts.get(loc.id, 0) > 0  # type: ignore[attr-defined]
            loc_map[loc.location_code.upper()] = loc
        return loc_map

    async def _batch_lookup_departments(
        self, organization_id: UUID, rows: list[dict[str, Any]]
    ) -> tuple[dict[str, Department], dict[str, Department], set[str]]:
        """Fetch departments by uppercase code or uppercase name, identifying ambiguities."""
        tokens = {
            str(r["department_code"]).strip().upper()
            for r in rows
            if r.get("department_code") and str(r["department_code"]).strip()
        }
        if not tokens:
            return {}, {}, set()

        stmt = select(Department).where(
            Department.organization_id == organization_id,
            or_(
                func.upper(Department.department_code).in_(tokens),
                func.upper(Department.name).in_(tokens),
            ),
        )
        res = await self.session.execute(stmt)
        depts = list(res.scalars().all())

        code_map: dict[str, Department] = {}
        name_counts: dict[str, int] = {}
        first_dept_by_name: dict[str, Department] = {}
        ambiguous_names: set[str] = set()

        for d in depts:
            if d.department_code:
                code_map[d.department_code.upper()] = d
            norm_name = d.name.upper()
            name_counts[norm_name] = name_counts.get(norm_name, 0) + 1
            if norm_name not in first_dept_by_name:
                first_dept_by_name[norm_name] = d

        name_map: dict[str, Department] = {}
        for norm_name, count in name_counts.items():
            if count == 1:
                name_map[norm_name] = first_dept_by_name[norm_name]
            else:
                ambiguous_names.add(norm_name)

        return code_map, name_map, ambiguous_names

    async def _batch_lookup_parents(
        self, organization_id: UUID, rows: list[dict[str, Any]]
    ) -> dict[str, Asset]:
        """Fetch parent assets by uppercase asset code."""
        codes = {
            str(r["parent_asset_code"]).strip().upper()
            for r in rows
            if r.get("parent_asset_code") and str(r["parent_asset_code"]).strip()
        }
        if not codes:
            return {}

        stmt = select(Asset).where(
            Asset.organization_id == organization_id,
            func.upper(Asset.asset_code).in_(codes),
        )
        res = await self.session.execute(stmt)
        return {a.asset_code.upper(): a for a in res.scalars().all()}

    async def _batch_lookup_existing_serials(
        self, organization_id: UUID, rows: list[dict[str, Any]]
    ) -> set[str]:
        """Find existing serial numbers in the database for duplicate warning."""
        serials = {
            str(r["serial_number"]).strip().upper()
            for r in rows
            if r.get("serial_number") and str(r["serial_number"]).strip()
        }
        if not serials:
            return set()

        stmt = select(func.upper(Asset.serial_number)).where(
            Asset.organization_id == organization_id,
            Asset.serial_number.is_not(None),
            func.upper(Asset.serial_number).in_(serials),
        )
        res = await self.session.execute(stmt)
        return {s for s in res.scalars().all() if s}

    async def _batch_lookup_existing_names(
        self, organization_id: UUID, rows: list[dict[str, Any]]
    ) -> set[tuple[str, UUID | None, UUID | None]]:
        """Find existing (name, location_id, department_id) combinations."""
        names = {
            str(r["name"]).strip().lower() for r in rows if r.get("name") and str(r["name"]).strip()
        }
        if not names:
            return set()

        stmt = select(func.lower(Asset.name), Asset.location_id, Asset.department_id).where(
            Asset.organization_id == organization_id,
            Asset.archived_at.is_(None),
            func.lower(Asset.name).in_(names),
        )
        res = await self.session.execute(stmt)
        return {(name, loc_id, dept_id) for name, loc_id, dept_id in res.all()}
