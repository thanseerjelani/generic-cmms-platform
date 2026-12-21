"""Lightweight CSV Export, All-or-Nothing Bulk CSV Import, and Material History service.

Strictly excludes cost, SAP, ABC, site/location, vendor, reservation, and Work Order fields.
Enforces bounded file size (5 MB), bounded row count (500 rows), and atomic all-or-nothing
commit using the exact Material creation, precision, and opening-stock rules.
"""

from __future__ import annotations

import csv
import io
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

import openpyxl
from pydantic import ValidationError as PydanticValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ValidationError
from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_attachment import AssetAttachment
from app.modules.attachments.models.file_object import FileObject
from app.modules.identity.models import AuditLog, User
from app.modules.inventory.code_generator import (
    generate_material_code,
    generate_transaction_number,
)
from app.modules.inventory.enums import (
    DEFAULT_UNIT_OF_MEASURE_CODE,
    DEFAULT_WEIGHT_UNIT_CODE,
    InventoryType,
    MaterialType,
    StockStatus,
    TransactionReasonCode,
    TransactionType,
)
from app.modules.inventory.exceptions import (
    InvalidQuantityPrecisionError,
    MaterialNotFoundError,
    StockPolicyValidationError,
)
from app.modules.inventory.models.inventory_transaction import InventoryTransaction
from app.modules.inventory.models.material import Material
from app.modules.inventory.models.material_category import MaterialCategory
from app.modules.inventory.models.material_document import MaterialDocument
from app.modules.inventory.models.stock_balance import StockBalance
from app.modules.inventory.models.stock_policy import StockPolicy
from app.modules.inventory.models.unit_of_measure import UnitOfMeasure
from app.modules.inventory.repositories.material_repository import MaterialRepository
from app.modules.inventory.schemas.export_import import (
    AvailableInventoryFileOut,
    BulkMaterialCommitResponse,
    BulkMaterialCreatedItem,
    BulkMaterialRowResult,
    BulkMaterialValidationResponse,
    MaterialHistoryEntryOut,
    MaterialHistoryListResponse,
)
from app.modules.inventory.schemas.material import MaterialCreateRequest
from app.modules.inventory.services.stock_status_service import StockStatusService
from app.modules.inventory.validators import (
    validate_quantity_precision,
    validate_stock_policy_bounds,
)

MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_IMPORT_ROWS = 500
MAX_EXPORT_ROWS = 5000
MAX_CATEGORY_NAME_LENGTH = 120
PENDING_CATEGORY_ID = UUID(int=0)

IMPORT_TEMPLATE_HEADERS: tuple[str, ...] = (
    "material_code",
    "material_name",
    "description",
    "inventory_type",
    "category_name",
    "material_type",
    "unit_code",
    "weight",
    "weight_unit_code",
    "dimensions",
    "opening_stock_quantity",
    "minimum_quantity",
    "maximum_quantity",
    "reorder_point",
    "safety_stock",
    "is_critical",
    "is_repairable",
    "is_hazardous",
    "is_active",
)

EXPORT_CSV_HEADERS: tuple[str, ...] = (
    "material_code",
    "material_name",
    "description",
    "inventory_type",
    "category_name",
    "material_type",
    "unit_code",
    "weight",
    "weight_unit_code",
    "dimensions",
    "on_hand_quantity",
    "minimum_quantity",
    "maximum_quantity",
    "reorder_point",
    "safety_stock",
    "stock_status",
    "is_critical",
    "is_repairable",
    "is_hazardous",
    "is_active",
    "created_at",
)

FORBIDDEN_IMPORT_COLUMNS: tuple[str, ...] = (
    "part_code",
    "lead_time_days",
    "minimum_order_quantity",
    "cost",
    "unit_cost",
    "price",
    "valuation",
    "sap",
    "abc",
    "site",
    "location",
    "warehouse",
    "bin",
    "vendor",
    "supplier",
    "work_order",
    "reserved",
    "available",
)


def _sanitize_csv_cell(value: Any) -> str:
    if value is None:
        return ""
    text_val = str(value)
    if text_val and text_val[0] in ("=", "+", "-", "@") and not _looks_numeric(text_val):
        return f"'{text_val}"
    return text_val


def _looks_numeric(text_val: str) -> bool:
    try:
        Decimal(text_val)
        return True
    except InvalidOperation:
        return False


def _import_file_kind(file_name: str, data: bytes) -> str | None:
    lower_name = file_name.lower()
    if lower_name.endswith(".xlsx") or data.startswith(b"PK\x03\x04"):
        return "xlsx"
    if lower_name.endswith(".csv"):
        return "csv"
    return None


def _cell_to_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return format(Decimal(str(value)), "f")
    return str(value).strip()


def _parse_csv_rows(data: bytes) -> tuple[list[str] | None, list[dict[str, str]], list[str]]:
    try:
        decoded = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return None, [], ["CSV file must be UTF-8 encoded."]

    reader = csv.DictReader(io.StringIO(decoded))
    raw_headers = reader.fieldnames
    if not raw_headers:
        return None, [], ["CSV header row is missing."]

    rows: list[dict[str, str]] = []
    for raw_row in reader:
        rows.append(
            {
                (k.strip().lower() if k is not None else ""): (v.strip() if v is not None else "")
                for k, v in raw_row.items()
            }
        )
    return [h for h in raw_headers if h is not None], rows, []


def _parse_xlsx_rows(data: bytes) -> tuple[list[str] | None, list[dict[str, str]], list[str]]:
    try:
        workbook = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception:
        return None, [], ["Excel file could not be read. Save it as .xlsx and try again."]

    try:
        sheet = workbook.active
        if sheet is None:
            return None, [], ["Excel file does not contain a worksheet."]

        header_row = next(sheet.iter_rows(min_row=1, max_row=1, values_only=True), None)
        if header_row is None or not any(cell is not None and str(cell).strip() for cell in header_row):
            return None, [], ["Excel header row is missing."]

        headers = [_cell_to_text(cell) for cell in header_row]
        rows: list[dict[str, str]] = []
        for raw_row in sheet.iter_rows(min_row=2, values_only=True):
            if raw_row is None or not any(cell is not None and str(cell).strip() for cell in raw_row):
                continue
            row: dict[str, str] = {}
            for index, header in enumerate(headers):
                key = header.strip().lower()
                if not key:
                    continue
                value = raw_row[index] if index < len(raw_row) else None
                row[key] = _cell_to_text(value)
            rows.append(row)
        return headers, rows, []
    finally:
        workbook.close()


def _parse_bool(raw: str | None, *, default: bool, field_label: str) -> bool:
    if raw is None or not raw.strip():
        return default
    norm = raw.strip().lower()
    if norm in ("true", "1", "yes", "y"):
        return True
    if norm in ("false", "0", "no", "n"):
        return False
    raise ValueError(f"{field_label} must be true/false or yes/no.")


def _parse_optional_decimal(raw: str | None, *, field_label: str) -> Decimal | None:
    if raw is None or not raw.strip():
        return None
    try:
        return Decimal(raw.strip())
    except InvalidOperation as exc:
        raise ValueError(f"{field_label} must be a valid decimal number.") from exc


class _ValidatedImportRow:
    """Internal validated row ready for atomic database persistence."""

    def __init__(
        self,
        *,
        row_number: int,
        payload: MaterialCreateRequest,
        category_id: UUID | None,
        category_name: str,
        uom: UnitOfMeasure,
        weight_uom: UnitOfMeasure,
        opening_qty: Decimal,
        weight: Decimal | None,
        min_q: Decimal | None,
        max_q: Decimal | None,
        reorder_q: Decimal | None,
        safety_q: Decimal | None,
    ) -> None:
        self.row_number = row_number
        self.payload = payload
        self.category_id = category_id
        self.category_name = category_name
        self.uom = uom
        self.weight_uom = weight_uom
        self.opening_qty = opening_qty
        self.weight = weight
        self.min_q = min_q
        self.max_q = max_q
        self.reorder_q = reorder_q
        self.safety_q = safety_q


class MaterialExportImportService:
    """Handles Material CSV export, all-or-nothing CSV bulk import, history, and file listing."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.material_repo = MaterialRepository(session)

    # ── Material Audit History ────────────────────────────────────────────────

    async def list_material_history(
        self,
        organization_id: UUID,
        material_id: UUID,
        *,
        page: int = 1,
        page_size: int = 25,
    ) -> MaterialHistoryListResponse:
        """Return paginated core.audit_logs records associated with an org-scoped Material."""
        mat = await self.material_repo.get_by_id(organization_id, material_id)
        if mat is None:
            raise MaterialNotFoundError(f"Material '{material_id}' was not found.")

        base_where = [
            AuditLog.target_type == "material",
            AuditLog.target_id == material_id,
        ]
        total = int(
            (
                await self.session.execute(
                    select(func.count(AuditLog.id)).where(*base_where)
                )
            ).scalar_one()
        )
        offset = (page - 1) * page_size
        stmt = (
            select(AuditLog, User.full_name)
            .outerjoin(User, AuditLog.actor_user_id == User.id)
            .where(*base_where)
            .order_by(AuditLog.occurred_at.desc(), AuditLog.id.desc())
            .offset(offset)
            .limit(page_size)
        )
        rows = (await self.session.execute(stmt)).all()
        items = [
            MaterialHistoryEntryOut(
                id=log.id,
                event_code=log.event_code,
                actor_user_id=log.actor_user_id,
                actor_name=actor_name,
                target_type=log.target_type,
                target_id=log.target_id,
                occurred_at=log.occurred_at,
                metadata=log.metadata_ or {},
            )
            for log, actor_name in rows
        ]
        return MaterialHistoryListResponse(
            items=items,
            total=total,
            page=page,
            page_size=page_size,
        )

    # ── Available Org Files for Attach Existing ───────────────────────────────

    async def list_available_files(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        limit: int = 50,
    ) -> list[AvailableInventoryFileOut]:
        """List org-scoped core.file_objects available for Material attachment."""
        stmt = (
            select(FileObject)
            .distinct()
            .outerjoin(User, FileObject.uploaded_by_user_id == User.id)
            .outerjoin(MaterialDocument, MaterialDocument.file_object_id == FileObject.id)
            .outerjoin(AssetAttachment, AssetAttachment.file_object_id == FileObject.id)
            .outerjoin(Asset, AssetAttachment.asset_id == Asset.id)
            .where(
                or_(
                    User.organization_id == organization_id,
                    MaterialDocument.organization_id == organization_id,
                    Asset.organization_id == organization_id,
                )
            )
            .order_by(FileObject.created_at.desc())
            .limit(limit)
            .options(selectinload(FileObject.uploader))
        )
        if search and search.strip():
            stmt = stmt.where(FileObject.file_name.ilike(f"%{search.strip()}%"))
        files = list((await self.session.execute(stmt)).scalars().all())
        return [
            AvailableInventoryFileOut(
                id=f.id,
                file_name=f.file_name,
                content_type=f.content_type,
                file_size_bytes=f.file_size_bytes,
                checksum_sha256=f.checksum_sha256,
                uploaded_by_name=f.uploader.full_name if f.uploader is not None else None,
                created_at=f.created_at,
            )
            for f in files
        ]

    # ── CSV Export ────────────────────────────────────────────────────────────

    async def export_materials_csv(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        category_id: UUID | None = None,
        material_type: MaterialType | None = None,
        inventory_type: InventoryType | None = None,
        is_active: bool | None = None,
        is_critical: bool | None = None,
        is_hazardous: bool | None = None,
        stock_status: StockStatus | None = None,
    ) -> str:
        """Generate bounded CSV export respecting active catalogue filters."""
        items, _ = await self.material_repo.list_materials(
            organization_id,
            search=search,
            category_id=category_id,
            material_type=material_type.value if material_type is not None else None,
            inventory_type=inventory_type.value if inventory_type is not None else None,
            is_active=is_active,
            is_critical=is_critical,
            is_hazardous=is_hazardous,
            stock_status=stock_status.value if stock_status is not None else None,
            page=1,
            page_size=MAX_EXPORT_ROWS,
        )

        # Ensure weight_unit is loaded for export
        if items:
            mat_ids = [m.id for m in items]
            loaded_stmt = (
                select(Material)
                .options(
                    selectinload(Material.category),
                    selectinload(Material.unit_of_measure),
                    selectinload(Material.weight_unit),
                    selectinload(Material.stock_balance),
                    selectinload(Material.stock_policy),
                )
                .where(Material.id.in_(mat_ids))
            )
            loaded_map = {
                m.id: m for m in (await self.session.execute(loaded_stmt)).scalars().all()
            }
            items = [loaded_map[m.id] for m in items if m.id in loaded_map]

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(EXPORT_CSV_HEADERS)

        for mat in items:
            on_hand = (
                mat.stock_balance.on_hand_quantity
                if mat.stock_balance is not None
                else Decimal("0")
            )
            policy = mat.stock_policy
            status = StockStatusService.evaluate_from_policy(
                on_hand_quantity=on_hand,
                stock_policy=policy,
                decimal_precision=mat.unit_of_measure.decimal_precision,
            )
            writer.writerow(
                [
                    _sanitize_csv_cell(mat.material_code),
                    _sanitize_csv_cell(mat.material_name),
                    _sanitize_csv_cell(mat.description),
                    mat.inventory_type,
                    _sanitize_csv_cell(mat.category.name),
                    mat.material_type,
                    mat.unit_of_measure.code,
                    _sanitize_csv_cell(mat.weight),
                    mat.weight_unit.code,
                    _sanitize_csv_cell(mat.dimensions),
                    str(on_hand),
                    _sanitize_csv_cell(policy.minimum_quantity if policy else None),
                    _sanitize_csv_cell(policy.maximum_quantity if policy else None),
                    _sanitize_csv_cell(policy.reorder_point if policy else None),
                    _sanitize_csv_cell(policy.safety_stock if policy else None),
                    status.value,
                    "true" if mat.is_critical else "false",
                    "true" if mat.is_repairable else "false",
                    "true" if mat.is_hazardous else "false",
                    "true" if mat.is_active else "false",
                    mat.created_at.isoformat(),
                ]
            )
        return buf.getvalue()

    # ── Bulk CSV Template ─────────────────────────────────────────────────────

    @staticmethod
    def build_import_template_csv(*, include_sample: bool = True) -> str:
        """Return canonical CSV template for bulk Material upload."""
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(IMPORT_TEMPLATE_HEADERS)
        if include_sample:
            writer.writerow(
                [
                    "SKF Deep Groove Bearing 6205",
                    "Standard sealed radial ball bearing",
                    "INTERNAL",
                    "Bearings",
                    "SPARE_PART",
                    "PCS",
                    "0.128",
                    "KG",
                    "25x52x15 mm",
                    "25",
                    "5",
                    "50",
                    "10",
                    "3",
                    "true",
                    "false",
                    "false",
                    "true",
                ]
            )
        return buf.getvalue()

    # ── Bulk CSV Validation & All-or-Nothing Commit ───────────────────────────

    async def _validate_csv_internal(
        self,
        organization_id: UUID,
        *,
        file_name: str,
        data: bytes,
    ) -> tuple[BulkMaterialValidationResponse, list[_ValidatedImportRow]]:
        file_errors: list[str] = []
        file_kind = _import_file_kind(file_name, data)
        if file_kind is None:
            file_errors.append(
                "Only .csv and .xlsx files are supported for bulk Material upload."
            )
        if not data:
            file_errors.append("Uploaded file is empty.")
        elif len(data) > MAX_IMPORT_FILE_BYTES:
            file_errors.append("File exceeds the maximum allowed size of 5 MB.")

        if file_errors:
            return (
                BulkMaterialValidationResponse(
                    total_rows=0,
                    valid_rows=0,
                    invalid_rows=0,
                    can_commit=False,
                    file_errors=file_errors,
                    rows=[],
                ),
                [],
            )

        if file_kind == "xlsx":
            raw_headers, raw_rows, parse_errors = _parse_xlsx_rows(data)
        else:
            raw_headers, raw_rows, parse_errors = _parse_csv_rows(data)
        if parse_errors:
            return (
                BulkMaterialValidationResponse(
                    total_rows=0,
                    valid_rows=0,
                    invalid_rows=0,
                    can_commit=False,
                    file_errors=parse_errors,
                    rows=[],
                ),
                [],
            )
        if not raw_headers:
            return (
                BulkMaterialValidationResponse(
                    total_rows=0,
                    valid_rows=0,
                    invalid_rows=0,
                    can_commit=False,
                    file_errors=["Header row is missing."],
                    rows=[],
                ),
                [],
            )

        normalized_headers = [h.strip().lower() for h in raw_headers if h is not None]
        for header in normalized_headers:
            for forbidden in FORBIDDEN_IMPORT_COLUMNS:
                if forbidden in header:
                    file_errors.append(
                        f"Column '{header}' is not permitted in Inventory V1 bulk upload "
                        "(Material Codes are auto-generated and cost/SAP/ABC/Site/WO fields "
                        "are excluded)."
                    )
                    break

        for req_col in ("material_name", "category_name"):
            if req_col not in normalized_headers:
                file_errors.append(f"Required column '{req_col}' is missing from the header.")

        if file_errors:
            return (
                BulkMaterialValidationResponse(
                    total_rows=0,
                    valid_rows=0,
                    invalid_rows=0,
                    can_commit=False,
                    file_errors=file_errors,
                    rows=[],
                ),
                [],
            )

        if not raw_rows:
            return (
                BulkMaterialValidationResponse(
                    total_rows=0,
                    valid_rows=0,
                    invalid_rows=0,
                    can_commit=False,
                    file_errors=["File contains no data rows to import."],
                    rows=[],
                ),
                [],
            )
        if len(raw_rows) > MAX_IMPORT_ROWS:
            return (
                BulkMaterialValidationResponse(
                    total_rows=len(raw_rows),
                    valid_rows=0,
                    invalid_rows=len(raw_rows),
                    can_commit=False,
                    file_errors=[
                        f"File contains {len(raw_rows)} rows, exceeding the maximum limit of "
                        f"{MAX_IMPORT_ROWS} rows per upload."
                    ],
                    rows=[],
                ),
                [],
            )

        # Preload active org categories & active UOMs once
        cat_rows = (
            await self.session.execute(
                select(MaterialCategory).where(
                    MaterialCategory.organization_id == organization_id
                )
            )
        ).scalars().all()
        categories_by_norm = {c.name.strip().lower(): c for c in cat_rows}

        uom_rows = (await self.session.execute(select(UnitOfMeasure))).scalars().all()
        uoms_by_code = {u.code.upper(): u for u in uom_rows}

        existing_codes = set(
            (await self.session.execute(select(Material.material_code))).scalars().all()
        )
        seen_batch_codes: set[str] = set()

        results: list[BulkMaterialRowResult] = []
        validated_rows: list[_ValidatedImportRow] = []

        for idx, raw_row in enumerate(raw_rows, start=2):
            row = {
                (k.strip().lower() if k is not None else ""): (v.strip() if isinstance(v, str) else _cell_to_text(v))
                for k, v in raw_row.items()
            }
            row_errors: list[str] = []
            raw_code = (row.get("material_code") or "").strip() or None
            if raw_code is not None:
                if len(raw_code) > 40:
                    row_errors.append("material_code must not exceed 40 characters.")
                elif raw_code in existing_codes:
                    row_errors.append(f"material_code '{raw_code}' already exists.")
                elif raw_code in seen_batch_codes:
                    row_errors.append(f"Duplicate material_code '{raw_code}' in CSV file.")
                else:
                    seen_batch_codes.add(raw_code)
            mat_name = row.get("material_name") or None
            cat_name = row.get("category_name") or None
            unit_code = (row.get("unit_code") or DEFAULT_UNIT_OF_MEASURE_CODE).upper()
            weight_unit_code = (
                row.get("weight_unit_code") or DEFAULT_WEIGHT_UNIT_CODE
            ).upper()
            opening_raw = row.get("opening_stock_quantity") or "0"

            # 1. Category lookup (case-insensitive). Missing names are created on commit.
            cat_obj = categories_by_norm.get(cat_name.lower()) if cat_name else None
            if not cat_name:
                row_errors.append("category_name is required.")
            elif len(cat_name) > MAX_CATEGORY_NAME_LENGTH:
                row_errors.append(
                    f"category_name must not exceed {MAX_CATEGORY_NAME_LENGTH} characters."
                )
            elif cat_obj is not None and not cat_obj.is_active:
                row_errors.append(f"Category '{cat_obj.name}' is inactive.")

            # 2. UOM lookups
            uom_obj = uoms_by_code.get(unit_code)
            if uom_obj is None:
                row_errors.append(f"Unit of measure '{unit_code}' is not recognized.")
            elif not uom_obj.is_active:
                row_errors.append(f"Unit of measure '{unit_code}' is inactive.")

            weight_uom_obj = uoms_by_code.get(weight_unit_code)
            if weight_uom_obj is None:
                row_errors.append(f"Weight unit '{weight_unit_code}' is not recognized.")
            elif not weight_uom_obj.is_active:
                row_errors.append(f"Weight unit '{weight_unit_code}' is inactive.")
            elif weight_uom_obj.unit_type != "WEIGHT":
                row_errors.append(
                    f"Weight unit '{weight_unit_code}' is not a weight unit "
                    "(e.g. KG, G, LB, OZ, TON)."
                )

            # 3. Parse enums, numbers, booleans
            inv_type_raw = (row.get("inventory_type") or InventoryType.INTERNAL.value).upper()
            try:
                inv_type = InventoryType(inv_type_raw)
            except ValueError:
                row_errors.append(
                    f"inventory_type '{inv_type_raw}' is invalid (allowed: INTERNAL, EXTERNAL)."
                )
                inv_type = InventoryType.INTERNAL

            mat_type_raw = (row.get("material_type") or MaterialType.SPARE_PART.value).upper()
            try:
                mat_type = MaterialType(mat_type_raw)
            except ValueError:
                allowed_mt = ", ".join(m.value for m in MaterialType)
                row_errors.append(
                    f"material_type '{mat_type_raw}' is invalid (allowed: {allowed_mt})."
                )
                mat_type = MaterialType.SPARE_PART

            parsed: dict[str, Any] = {}
            for field_name, label, parser in (
                ("weight", "weight", _parse_optional_decimal),
                ("opening_stock_quantity", "opening_stock_quantity", _parse_optional_decimal),
                ("minimum_quantity", "minimum_quantity", _parse_optional_decimal),
                ("maximum_quantity", "maximum_quantity", _parse_optional_decimal),
                ("reorder_point", "reorder_point", _parse_optional_decimal),
                ("safety_stock", "safety_stock", _parse_optional_decimal),
            ):
                try:
                    parsed[field_name] = parser(row.get(field_name), field_label=label)
                except ValueError as exc:
                    row_errors.append(str(exc))

            for bool_field, default_val in (
                ("is_critical", False),
                ("is_repairable", False),
                ("is_hazardous", False),
                ("is_active", True),
            ):
                try:
                    parsed[bool_field] = _parse_bool(
                        row.get(bool_field), default=default_val, field_label=bool_field
                    )
                except ValueError as exc:
                    row_errors.append(str(exc))

            # 4. Schema + UOM precision + Stock Policy validation
            if not row_errors and cat_name and uom_obj and weight_uom_obj:
                try:
                    raw_opening = parsed.get("opening_stock_quantity")
                    opening_dec = (
                        raw_opening if isinstance(raw_opening, Decimal) else Decimal("0")
                    )
                    req_payload = MaterialCreateRequest(
                        material_code=raw_code,
                        material_name=mat_name or "",
                        description=row.get("description") or None,
                        inventory_type=inv_type,
                        category_id=cat_obj.id if cat_obj is not None else PENDING_CATEGORY_ID,
                        material_type=mat_type,
                        unit_of_measure_id=uom_obj.id,
                        weight=parsed.get("weight"),
                        weight_unit_id=weight_uom_obj.id,
                        dimensions=row.get("dimensions") or None,
                        is_critical=bool(parsed.get("is_critical", False)),
                        is_repairable=bool(parsed.get("is_repairable", False)),
                        is_hazardous=bool(parsed.get("is_hazardous", False)),
                        is_active=bool(parsed.get("is_active", True)),
                        opening_stock_quantity=opening_dec,
                        minimum_quantity=parsed.get("minimum_quantity"),
                        maximum_quantity=parsed.get("maximum_quantity"),
                        reorder_point=parsed.get("reorder_point"),
                        safety_stock=parsed.get("safety_stock"),
                    )
                    opening_qty = validate_quantity_precision(
                        req_payload.opening_stock_quantity,
                        decimal_precision=uom_obj.decimal_precision,
                        field_label="opening_stock_quantity",
                        uom_code=uom_obj.code,
                    )
                    weight = (
                        validate_quantity_precision(
                            req_payload.weight,
                            decimal_precision=weight_uom_obj.decimal_precision,
                            field_label="weight",
                            uom_code=weight_uom_obj.code,
                        )
                        if req_payload.weight is not None
                        else None
                    )
                    min_q, max_q, reorder_q, safety_q = validate_stock_policy_bounds(
                        minimum_quantity=req_payload.minimum_quantity,
                        maximum_quantity=req_payload.maximum_quantity,
                        reorder_point=req_payload.reorder_point,
                        safety_stock=req_payload.safety_stock,
                        decimal_precision=uom_obj.decimal_precision,
                        uom_code=uom_obj.code,
                    )
                    validated_rows.append(
                        _ValidatedImportRow(
                            row_number=idx,
                            payload=req_payload,
                            category_id=cat_obj.id if cat_obj is not None else None,
                            category_name=cat_name,
                            uom=uom_obj,
                            weight_uom=weight_uom_obj,
                            opening_qty=opening_qty,
                            weight=weight,
                            min_q=min_q,
                            max_q=max_q,
                            reorder_q=reorder_q,
                            safety_q=safety_q,
                        )
                    )
                except PydanticValidationError as exc:
                    for err in exc.errors():
                        loc = ".".join(str(p) for p in err.get("loc", ()))
                        msg = err.get("msg", "Invalid value")
                        row_errors.append(f"{loc}: {msg}" if loc else msg)
                except (
                    ValidationError,
                    InvalidQuantityPrecisionError,
                    StockPolicyValidationError,
                ) as exc:
                    row_errors.append(exc.message)

            results.append(
                BulkMaterialRowResult(
                    row_number=idx,
                    material_name=mat_name,
                    category_name=cat_name,
                    unit_code=unit_code,
                    opening_stock_quantity=opening_raw,
                    is_valid=len(row_errors) == 0,
                    errors=row_errors,
                )
            )

        valid_count = sum(1 for r in results if r.is_valid)
        invalid_count = len(results) - valid_count
        return (
            BulkMaterialValidationResponse(
                total_rows=len(results),
                valid_rows=valid_count,
                invalid_rows=invalid_count,
                can_commit=invalid_count == 0 and valid_count > 0,
                file_errors=[],
                rows=results,
            ),
            validated_rows,
        )

    async def validate_bulk_csv(
        self,
        organization_id: UUID,
        *,
        file_name: str,
        data: bytes,
    ) -> BulkMaterialValidationResponse:
        """Dry-run validate a Material CSV file without persisting anything."""
        summary, _ = await self._validate_csv_internal(
            organization_id, file_name=file_name, data=data
        )
        return summary

    async def _ensure_import_categories(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        validated_rows: list[_ValidatedImportRow],
        now: datetime,
    ) -> None:
        """Create missing categories and bind every import row to a case-insensitive match."""
        cat_rows = (
            await self.session.execute(
                select(MaterialCategory).where(
                    MaterialCategory.organization_id == organization_id
                )
            )
        ).scalars().all()
        categories_by_norm = {c.name.strip().lower(): c for c in cat_rows}

        pending_names: dict[str, str] = {}
        for item in validated_rows:
            norm = item.category_name.strip().lower()
            if item.category_id is None and norm not in categories_by_norm:
                pending_names.setdefault(norm, item.category_name.strip())

        for norm, display_name in pending_names.items():
            category = MaterialCategory(
                organization_id=organization_id,
                name=display_name,
                is_active=True,
                created_by_user_id=actor_user_id,
                updated_by_user_id=actor_user_id,
                created_at=now,
                updated_at=now,
            )
            try:
                async with self.session.begin_nested():
                    self.session.add(category)
                    await self.session.flush()
            except IntegrityError:
                existing = (
                    await self.session.execute(
                        select(MaterialCategory).where(
                            MaterialCategory.organization_id == organization_id,
                            func.lower(func.btrim(MaterialCategory.name)) == norm,
                        )
                    )
                ).scalar_one_or_none()
                if existing is None:
                    raise ValidationError(
                        f"Category '{display_name}' could not be created. Re-validate the file and try again."
                    )
                categories_by_norm[norm] = existing
                continue
            categories_by_norm[norm] = category

        for item in validated_rows:
            matched = categories_by_norm.get(item.category_name.strip().lower())
            if matched is None:
                raise ValidationError(
                    f"Category '{item.category_name}' could not be resolved for import."
                )
            if not matched.is_active:
                raise ValidationError(f"Category '{matched.name}' is inactive.")
            item.category_id = matched.id

    async def commit_bulk_csv(
        self,
        organization_id: UUID,
        actor_user_id: UUID,
        *,
        file_name: str,
        data: bytes,
    ) -> BulkMaterialCommitResponse:
        """Atomically import all validated rows from a CSV file (all-or-nothing)."""
        summary, validated_rows = await self._validate_csv_internal(
            organization_id, file_name=file_name, data=data
        )
        if not summary.can_commit:
            raise ValidationError(
                f"Bulk upload aborted: {summary.invalid_rows} invalid row(s) or file errors "
                "must be resolved before importing."
            )

        created_items: list[BulkMaterialCreatedItem] = []
        now = datetime.now(timezone.utc)
        try:
            await self._ensure_import_categories(
                organization_id, actor_user_id, validated_rows, now
            )
            for item in validated_rows:
                if item.category_id is None:
                    raise ValidationError(
                        f"Category '{item.category_name}' could not be resolved for import."
                    )
                mat_code = item.payload.material_code or await generate_material_code(self.session)
                mat = Material(
                    material_code=mat_code,
                    organization_id=organization_id,
                    material_name=item.payload.material_name,
                    description=item.payload.description,
                    inventory_type=item.payload.inventory_type.value,
                    category_id=item.category_id,
                    material_type=item.payload.material_type.value,
                    unit_of_measure_id=item.uom.id,
                    weight=item.weight,
                    weight_unit_id=item.weight_uom.id,
                    dimensions=item.payload.dimensions,
                    technical_specifications=item.payload.technical_specifications,
                    is_critical=item.payload.is_critical,
                    is_repairable=item.payload.is_repairable,
                    is_hazardous=item.payload.is_hazardous,
                    is_active=item.payload.is_active,
                    created_by_user_id=actor_user_id,
                    updated_by_user_id=actor_user_id,
                    created_at=now,
                    updated_at=now,
                )
                await self.material_repo.create_material(mat)

                balance = StockBalance(
                    material_id=mat.id,
                    on_hand_quantity=item.opening_qty,
                    version=1,
                    created_at=now,
                    updated_at=now,
                )
                await self.material_repo.create_stock_balance(balance)

                has_policy = any(
                    v is not None
                    for v in (item.min_q, item.max_q, item.reorder_q, item.safety_q)
                )
                if has_policy:
                    policy = StockPolicy(
                        material_id=mat.id,
                        minimum_quantity=item.min_q,
                        maximum_quantity=item.max_q,
                        reorder_point=item.reorder_q,
                        safety_stock=item.safety_q,
                        created_by_user_id=actor_user_id,
                        updated_by_user_id=actor_user_id,
                        created_at=now,
                        updated_at=now,
                    )
                    await self.material_repo.create_stock_policy(policy)

                if item.opening_qty > Decimal("0"):
                    tx_num = await generate_transaction_number(self.session)
                    tx = InventoryTransaction(
                        transaction_number=tx_num,
                        organization_id=organization_id,
                        material_id=mat.id,
                        transaction_type=TransactionType.RECEIPT.value,
                        adjustment_direction=None,
                        quantity=item.opening_qty,
                        quantity_delta=item.opening_qty,
                        balance_after=item.opening_qty,
                        unit_of_measure_id=item.uom.id,
                        reason_code=TransactionReasonCode.OPENING_BALANCE.value,
                        reason_text="Opening stock recorded during bulk material upload.",
                        reference_text=None,
                        idempotency_key=None,
                        created_by_user_id=actor_user_id,
                        created_at=now,
                    )
                    await self.material_repo.create_transaction(tx)

                created_items.append(
                    BulkMaterialCreatedItem(
                        id=mat.id,
                        material_code=mat.material_code,
                        material_name=mat.material_name,
                        opening_stock_quantity=str(item.opening_qty),
                    )
                )

            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise

        return BulkMaterialCommitResponse(
            imported_count=len(created_items),
            created_materials=created_items,
        )
