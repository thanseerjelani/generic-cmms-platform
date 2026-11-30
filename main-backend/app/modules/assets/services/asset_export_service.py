"""Asset Export Service for CSV, XLSX, and PDF formats.

Enforces:
- Organization boundary and user location scoping.
- Export scopes: Selected Assets, All Matching Assets, and Current Page Only.
- Hard maximum ceiling of 5,000 assets.
- Formula-injection defenses (CWE-1236) on CSV and XLSX outputs.
- UTF-8 BOM encoding for CSV, openpyxl-typed cell formatting for XLSX, and
  print-ready landscape MaintOps Asset Register PDF via ReportLab.
"""

from __future__ import annotations

import csv
import io
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any
from uuid import UUID
from xml.sax.saxutils import escape as xml_escape

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfgen import canvas as pdf_canvas
from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ValidationError
from app.modules.assets.models.asset import Asset
from app.modules.assets.repositories.asset_repository import AssetRepository
from app.modules.assets.schemas.export_import import (
    AssetExportFormat,
    AssetExportRequest,
    AssetExportScope,
)
from app.modules.locations.models.location import Location
from app.modules.locations.repositories.location_repository import LocationRepository

MAX_EXPORT_ROWS = 5000

# Canonical export columns: (attribute_or_getter, Column Header)
EXPORT_COLUMNS: list[tuple[str, str]] = [
    ("asset_code", "Asset Code"),
    ("name", "Asset Name"),
    ("status", "Status"),
    ("asset_level", "Asset Level"),
    ("criticality_rating", "Criticality"),
    ("category_name", "Category Name"),
    ("location_code", "Location Code"),
    ("location_name", "Location Name"),
    ("department_name", "Department Name"),
    ("parent_asset_code", "Parent Asset Code"),
    ("parent_asset_name", "Parent Asset Name"),
    ("manufacturer", "Manufacturer"),
    ("model", "Model Number"),
    ("serial_number", "Serial Number"),
    ("year_of_manufacture", "Year of Manufacture"),
    ("installation_date", "Installation Date"),
    ("commissioning_date", "Commissioning Date"),
    ("last_maintenance_date", "Last Maintenance Date"),
    ("next_maintenance_date", "Next Maintenance Date"),
    ("maintenance_type", "Maintenance Type"),
    ("planned_production_time_hours", "Planned Production Time (hours)"),
    ("ideal_cycle_time_minutes", "Ideal Cycle Time (minutes)"),
    ("design_capacity", "Design Capacity"),
    ("capacity_unit", "Capacity Unit"),
    ("description", "Description"),
    ("technical_specifications", "Technical Specifications"),
    ("is_archived", "Archived"),
    ("created_at", "Created At"),
]

FORMULA_TRIGGERS = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(value: Any) -> Any:
    """Sanitize values for CSV to prevent formula injection (CWE-1236).

    String values starting with formula trigger characters are escaped with a leading single quote.
    Legitimate negative numbers, dates, and non-string types are preserved without corruption.
    """
    if value is None:
        return ""
    if isinstance(value, bool):
        return "YES" if value else "NO"
    if isinstance(value, (int, float, Decimal)):
        return value
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if not isinstance(value, str):
        value = str(value)

    if value and value[0] in FORMULA_TRIGGERS:
        return f"'{value}"
    return value


def sanitize_xlsx_text(value: str) -> str:
    """Sanitize string values for Excel to prevent formula interpretation."""
    if value and value[0] in FORMULA_TRIGGERS:
        return f"'{value}"
    return value


class AssetExportService:
    """Service orchestrating CSV and XLSX asset exports."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = AssetRepository(session)
        self.location_repo = LocationRepository(session)

    async def _resolve_location_ids(
        self, root_location_id: UUID, include_descendants: bool = True
    ) -> list[UUID]:
        loc_stmt = select(Location.id).where(Location.id == root_location_id)
        loc_res = await self.session.execute(loc_stmt)
        if loc_res.scalar_one_or_none() is None:
            return []
        if not include_descendants:
            return [root_location_id]
        subtree_ids = await self.location_repo.get_subtree_ids(root_location_id)
        return list(subtree_ids)

    async def _resolve_permitted_location_ids(
        self,
        user_id: UUID,
        location_id: UUID | None,
        include_descendant_locations: bool,
        is_location_unassigned: bool,
    ) -> tuple[list[UUID] | None, bool]:
        """Resolve effective location filter IDs respecting user's location scope."""
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)
        if scoped_ids is not None:
            if is_location_unassigned:
                return ([], True)
            if location_id is not None:
                if location_id not in scoped_ids:
                    return ([], True)
                if include_descendant_locations:
                    descendant_ids = await self._resolve_location_ids(
                        location_id, include_descendants=True
                    )
                    permitted = [lid for lid in descendant_ids if lid in scoped_ids]
                    return (permitted, len(permitted) == 0)
                return ([location_id], False)
            if not scoped_ids:
                return ([], True)
            return (list(scoped_ids), False)
        else:
            if is_location_unassigned:
                return (None, False)
            if location_id is not None:
                if include_descendant_locations:
                    descendant_ids = await self._resolve_location_ids(
                        location_id, include_descendants=True
                    )
                    return (descendant_ids, False)
                return ([location_id], False)
            return (None, False)

    async def export_assets(
        self,
        organization_id: UUID,
        user_id: UUID,
        request: AssetExportRequest,
    ) -> tuple[bytes, str, str]:
        """Fetch matching assets, enforce scoping, and format as CSV or XLSX.

        Returns:
            tuple of (file_bytes, media_type, filename)
        """
        assets = await self._fetch_export_records(organization_id, user_id, request)

        now_utc = datetime.now(timezone.utc)
        timestamp_str = now_utc.strftime("%Y%m%d_%H%M%S")
        if request.format == AssetExportFormat.CSV:
            data = self._generate_csv(assets)
            media_type = "text/csv; charset=utf-8"
            filename = f"maintops_assets_export_{timestamp_str}.csv"
        elif request.format == AssetExportFormat.XLSX:
            data = self._generate_xlsx(assets)
            media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            filename = f"maintops_assets_export_{timestamp_str}.xlsx"
        elif request.format == AssetExportFormat.PDF:
            data = self._generate_pdf(assets, request, generated_at=now_utc)
            media_type = "application/pdf"
            filename = f"maintops_assets_export_{timestamp_str}.pdf"
        else:
            raise ValidationError(
                f"Unsupported export format: {request.format}",
                detail="UNSUPPORTED_EXPORT_FORMAT",
            )

        return data, media_type, filename

    async def _fetch_export_records(
        self,
        organization_id: UUID,
        user_id: UUID,
        request: AssetExportRequest,
    ) -> list[Asset]:
        """Query and validate asset records adhering to scope and location permissions."""
        scoped_ids = await self.location_repo.get_scoped_location_ids(user_id)

        # ── Scope 1: Explicit Selected Assets ─────────────────────────────────
        if request.scope == AssetExportScope.SELECTED or (
            request.asset_ids and request.scope != AssetExportScope.CURRENT_PAGE
        ):
            if not request.asset_ids:
                return []
            if len(request.asset_ids) > MAX_EXPORT_ROWS:
                raise ValidationError(
                    f"Export exceeds the limit of {MAX_EXPORT_ROWS} assets. "
                    f"Selected {len(request.asset_ids)} assets.",
                    detail="EXPORT_LIMIT_EXCEEDED",
                )

            stmt = (
                select(Asset)
                .where(
                    Asset.organization_id == organization_id,
                    Asset.id.in_(request.asset_ids),
                )
                .options(
                    selectinload(Asset.category),
                    selectinload(Asset.location),
                    selectinload(Asset.department),
                    selectinload(Asset.parent),
                )
            )

            # Apply location scoping to explicit selection
            if scoped_ids is not None:
                stmt = stmt.where(
                    Asset.location_id.is_not(None),
                    Asset.location_id.in_(scoped_ids),
                )

            result = await self.session.execute(stmt)
            records = list(result.scalars().all())

            # Validate that selected IDs are valid and in scope for caller
            if len(records) != len(request.asset_ids):
                found_ids = {r.id for r in records}
                missing_or_forbidden = [
                    str(aid) for aid in request.asset_ids if aid not in found_ids
                ]
                raise ValidationError(
                    f"One or more selected assets were not found or outside your permitted location scope: "
                    f"{', '.join(missing_or_forbidden[:5])}",
                    detail="SELECTED_ASSETS_OUT_OF_SCOPE",
                )
            return records

        # ── Scope 2 & 3: Filter-Based Query (All Matching or Current Page) ────
        loc_ids, is_empty = await self._resolve_permitted_location_ids(
            user_id=user_id,
            location_id=request.location_id,
            include_descendant_locations=request.include_descendant_locations,
            is_location_unassigned=request.is_location_unassigned,
        )
        if is_empty:
            return []

        clauses = self.repo._build_filter_clauses(
            organization_id,
            search=request.search,
            category_id=request.category_id,
            is_category_unassigned=request.is_category_unassigned,
            asset_level=request.asset_level,
            criticality_rating=request.criticality_rating,
            location_ids=loc_ids,
            is_location_unassigned=request.is_location_unassigned,
            department_id=request.department_id,
            parent_asset_id=request.parent_asset_id,
            manufacturer=request.manufacturer,
        )

        # Archival status filter logic
        if not request.include_archived:
            if request.is_archived is True:
                clauses.append(Asset.archived_at.is_not(None))
            else:
                clauses.append(Asset.archived_at.is_(None))

        # Operational status filter
        if request.status:
            clauses.append(Asset.status == request.status)

        # Check total matching count
        count_stmt = select(func.count()).select_from(Asset).where(*clauses)
        total_count = await self.session.scalar(count_stmt) or 0

        if request.scope == AssetExportScope.ALL_MATCHING:
            if total_count > MAX_EXPORT_ROWS:
                raise ValidationError(
                    f"Export exceeds the limit of {MAX_EXPORT_ROWS:,} assets (matched {total_count}). "
                    "Please narrow your search or filters.",
                    detail="EXPORT_LIMIT_EXCEEDED",
                )
            limit = MAX_EXPORT_ROWS
            offset = 0
        else:  # CURRENT_PAGE
            limit = request.page_size
            offset = (request.page - 1) * request.page_size

        # Sorting
        sort_col = getattr(Asset, request.sort_by, Asset.created_at)
        order_expr = sort_col.desc() if request.sort_desc else sort_col.asc()

        data_stmt = (
            select(Asset)
            .where(*clauses)
            .order_by(order_expr)
            .limit(limit)
            .offset(offset)
            .options(
                selectinload(Asset.category),
                selectinload(Asset.location),
                selectinload(Asset.department),
                selectinload(Asset.parent),
            )
        )
        result = await self.session.execute(data_stmt)
        return list(result.scalars().all())

    def _extract_row_data(self, asset: Asset) -> dict[str, Any]:
        """Map an Asset model instance to a row dictionary of exported attributes."""
        return {
            "asset_code": asset.asset_code,
            "name": asset.name,
            "status": asset.status,
            "asset_level": asset.asset_level,
            "criticality_rating": asset.criticality_rating or "",
            "category_name": asset.category.name if asset.category else "Unassigned",
            "location_code": asset.location.location_code if asset.location else "",
            "location_name": asset.location.name if asset.location else "",
            "department_name": asset.department.name if asset.department else "",
            "parent_asset_code": asset.parent.asset_code if asset.parent else "",
            "parent_asset_name": asset.parent.name if asset.parent else "",
            "manufacturer": asset.manufacturer or "",
            "model": asset.model or "",
            "serial_number": asset.serial_number or "",
            "year_of_manufacture": asset.year_of_manufacture or "",
            "installation_date": asset.installation_date or "",
            "commissioning_date": asset.commissioning_date or "",
            "last_maintenance_date": asset.last_maintenance_date or "",
            "next_maintenance_date": asset.next_maintenance_date or "",
            "maintenance_type": asset.maintenance_type or "",
            "planned_production_time_hours": asset.planned_production_time_hours or "",
            "ideal_cycle_time_minutes": asset.ideal_cycle_time_minutes or "",
            "design_capacity": asset.design_capacity or "",
            "capacity_unit": asset.capacity_unit or "",
            "description": asset.description or "",
            "technical_specifications": asset.technical_specifications or "",
            "is_archived": "YES" if asset.archived_at else "NO",
            "created_at": (
                asset.created_at.strftime("%Y-%m-%d %H:%M:%S") if asset.created_at else ""
            ),
        }

    def _generate_csv(self, assets: list[Asset]) -> bytes:
        """Generate UTF-8 BOM CSV bytes with formula injection defense."""
        output = io.StringIO()
        # UTF-8 BOM prefix (\ufeff)
        output.write("\ufeff")

        writer = csv.writer(output, lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
        headers = [col[1] for col in EXPORT_COLUMNS]
        writer.writerow(headers)

        for asset in assets:
            row_dict = self._extract_row_data(asset)
            row_values = [sanitize_csv_cell(row_dict[col[0]]) for col in EXPORT_COLUMNS]
            writer.writerow(row_values)

        return output.getvalue().encode("utf-8")

    def _generate_xlsx(self, assets: list[Asset]) -> bytes:
        """Generate formatted Excel (XLSX) workbook with typed cells."""
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Assets"

        headers = [col[1] for col in EXPORT_COLUMNS]
        ws.append(headers)

        # Style Header Row
        header_fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
        header_font = Font(name="Calibri", size=11, bold=True, color="0F172A")
        thin_border = Border(
            left=Side(style="thin", color="CBD5E1"),
            right=Side(style="thin", color="CBD5E1"),
            top=Side(style="thin", color="CBD5E1"),
            bottom=Side(style="thin", color="CBD5E1"),
        )

        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.border = thin_border
            cell.alignment = Alignment(horizontal="left", vertical="center")

        ws.row_dimensions[1].height = 24

        # Append data rows
        for asset in assets:
            row_dict = self._extract_row_data(asset)
            row_values: list[Any] = []
            for col_key, _ in EXPORT_COLUMNS:
                val = row_dict[col_key]
                if val == "":
                    row_values.append(None)
                elif isinstance(val, (int, float, Decimal)):
                    row_values.append(float(val) if isinstance(val, Decimal) else val)
                elif isinstance(val, (date, datetime)):
                    row_values.append(val.isoformat())
                else:
                    # String: escape potential formula triggers
                    str_val = str(val)
                    row_values.append(sanitize_xlsx_text(str_val))
            ws.append(row_values)

        # Auto-fit column widths
        for col_idx, col_header in enumerate(headers, start=1):
            max_len = len(col_header)
            for row_idx in range(2, min(len(assets) + 2, 100)):
                cell_val = ws.cell(row=row_idx, column=col_idx).value
                if cell_val is not None:
                    max_len = max(max_len, len(str(cell_val)))
            col_letter = get_column_letter(col_idx)
            ws.column_dimensions[col_letter].width = max(max_len + 3, 12)

        output = io.BytesIO()
        wb.save(output)
        return output.getvalue()

    def _format_pdf_enum_label(self, raw_value: str | None) -> str:
        """Convert backend UPPER_SNAKE enum codes into readable labels."""
        if not raw_value:
            return "—"
        return raw_value.replace("_", " ").title()

    def _build_pdf_scope_label(self, request: AssetExportRequest) -> str:
        """Human-readable label for the requested export scope."""
        if request.scope == AssetExportScope.SELECTED:
            return "Selected Assets"
        if request.scope == AssetExportScope.CURRENT_PAGE:
            return f"Current Page (Page {request.page}, Size {request.page_size})"
        return "All Matching Assets"

    def _build_pdf_filter_summary(self, request: AssetExportRequest) -> str:
        """Summarize active filters for the PDF register metadata header."""
        if request.scope == AssetExportScope.SELECTED:
            count = len(request.asset_ids or [])
            return f"Explicit selection ({count:,} requested ID(s))"

        parts: list[str] = []
        if request.include_archived:
            parts.append("View: Current & Archived")
        elif request.is_archived:
            parts.append("View: Archived Only")
        else:
            parts.append("View: Current Assets")

        if request.search:
            parts.append(f'Search: "{request.search}"')
        if request.status:
            parts.append(f"Status: {self._format_pdf_enum_label(request.status)}")
        if request.asset_level:
            parts.append(f"Level: {self._format_pdf_enum_label(request.asset_level)}")
        if request.criticality_rating:
            parts.append(f"Criticality: {self._format_pdf_enum_label(request.criticality_rating)}")
        if request.is_category_unassigned:
            parts.append("Category: Unassigned")
        elif request.category_id:
            parts.append("Category: Filtered")
        if request.is_location_unassigned:
            parts.append("Location: Unassigned")
        elif request.location_id:
            desc_flag = "incl. descendants" if request.include_descendant_locations else "exact"
            parts.append(f"Location: Filtered ({desc_flag})")
        if request.department_id:
            parts.append("Department: Filtered")
        if request.manufacturer:
            parts.append(f'Manufacturer: "{request.manufacturer}"')
        if request.parent_asset_id:
            parts.append("Parent Asset: Filtered")

        sort_dir = "Desc" if request.sort_desc else "Asc"
        parts.append(f"Sort: {request.sort_by} ({sort_dir})")
        return " | ".join(parts)

    def _generate_pdf(
        self,
        assets: list[Asset],
        request: AssetExportRequest,
        generated_at: datetime,
    ) -> bytes:
        """Generate a print-ready landscape MaintOps Asset Register PDF via ReportLab."""
        output = io.BytesIO()
        page_size = landscape(A4)
        generated_label = generated_at.strftime("%Y-%m-%d %H:%M:%S UTC")

        class _NumberedCanvas(pdf_canvas.Canvas):
            """Two-pass canvas drawing MaintOps running header and 'Page X of Y' footer."""

            def __init__(self, *args: Any, **kwargs: Any) -> None:
                super().__init__(*args, **kwargs)
                self._saved_page_states: list[dict[str, Any]] = []

            def showPage(self) -> None:
                self._saved_page_states.append(dict(self.__dict__))
                self._startPage()

            def save(self) -> None:
                total_pages = len(self._saved_page_states)
                for state in self._saved_page_states:
                    self.__dict__.update(state)
                    self._draw_chrome(total_pages)
                    super().showPage()
                super().save()

            def _draw_chrome(self, total_pages: int) -> None:
                width, height = page_size
                margin_x = 28

                self.saveState()
                # Running header bar
                self.setFont("Helvetica-Bold", 10)
                self.setFillColor(colors.HexColor("#0F172A"))
                self.drawString(margin_x, height - 28, "MaintOps")

                self.setFont("Helvetica", 9)
                self.setFillColor(colors.HexColor("#475569"))
                self.drawString(margin_x + 54, height - 28, "|  Asset Register (Print-Friendly)")

                self.setFont("Helvetica", 8)
                self.drawRightString(
                    width - margin_x,
                    height - 28,
                    f"Generated: {generated_label}",
                )

                self.setStrokeColor(colors.HexColor("#CBD5E1"))
                self.setLineWidth(0.75)
                self.line(margin_x, height - 35, width - margin_x, height - 35)

                # Running footer bar
                self.line(margin_x, 30, width - margin_x, 30)
                self.setFont("Helvetica", 7.5)
                self.setFillColor(colors.HexColor("#64748B"))
                self.drawString(
                    margin_x,
                    19,
                    "MaintOps Asset Register — Condensed print-friendly register. "
                    "Use CSV or XLSX for all 28 structured fields.",
                )
                self.setFont("Helvetica-Bold", 8)
                self.setFillColor(colors.HexColor("#334155"))
                self.drawRightString(
                    width - margin_x,
                    19,
                    f"Page {self._pageNumber} of {total_pages}",
                )
                self.restoreState()

        doc = SimpleDocTemplate(
            output,
            pagesize=page_size,
            leftMargin=28,
            rightMargin=28,
            topMargin=46,
            bottomMargin=38,
            title="MaintOps Asset Register",
            author="MaintOps CMMS",
        )

        styles = getSampleStyleSheet()
        title_style = ParagraphStyle(
            "MaintOpsPdfTitle",
            parent=styles["Heading1"],
            fontName="Helvetica-Bold",
            fontSize=15,
            leading=19,
            textColor=colors.HexColor("#0F172A"),
            spaceAfter=4,
        )
        subtitle_style = ParagraphStyle(
            "MaintOpsPdfSubtitle",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=12,
            textColor=colors.HexColor("#475569"),
            spaceAfter=8,
        )
        meta_label_style = ParagraphStyle(
            "MaintOpsPdfMetaLabel",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=11,
            textColor=colors.HexColor("#334155"),
        )
        meta_value_style = ParagraphStyle(
            "MaintOpsPdfMetaValue",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=8,
            leading=11,
            textColor=colors.HexColor("#0F172A"),
        )
        header_cell_style = ParagraphStyle(
            "MaintOpsPdfHeaderCell",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.8,
            leading=10,
            textColor=colors.white,
        )
        code_cell_style = ParagraphStyle(
            "MaintOpsPdfCodeCell",
            parent=styles["Normal"],
            fontName="Courier-Bold",
            fontSize=7.5,
            leading=10,
            textColor=colors.HexColor("#0F172A"),
        )
        name_cell_style = ParagraphStyle(
            "MaintOpsPdfNameCell",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.8,
            leading=10.5,
            textColor=colors.HexColor("#0F172A"),
        )
        body_cell_style = ParagraphStyle(
            "MaintOpsPdfBodyCell",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=7.5,
            leading=10,
            textColor=colors.HexColor("#1E293B"),
        )
        empty_style = ParagraphStyle(
            "MaintOpsPdfEmpty",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=10,
            leading=14,
            textColor=colors.HexColor("#475569"),
        )

        elements: list[Any] = [
            Paragraph("Asset Register", title_style),
            Paragraph(
                "Print-friendly operational summary of MaintOps Asset Master records. "
                "For full structured export of all 28 fields, use CSV or Excel (.xlsx).",
                subtitle_style,
            ),
        ]

        # Metadata banner table (total width = 785pt)
        scope_label = xml_escape(self._build_pdf_scope_label(request))
        filter_summary = xml_escape(self._build_pdf_filter_summary(request))
        meta_rows = [
            [
                Paragraph("Export Scope", meta_label_style),
                Paragraph(scope_label, meta_value_style),
                Paragraph("Records Exported", meta_label_style),
                Paragraph(f"{len(assets):,}", meta_value_style),
                Paragraph("Generated (UTC)", meta_label_style),
                Paragraph(xml_escape(generated_label), meta_value_style),
            ],
            [
                Paragraph("Active Filters", meta_label_style),
                Paragraph(filter_summary, meta_value_style),
                "",
                "",
                "",
                "",
            ],
        ]
        meta_table = Table(meta_rows, colWidths=[72, 188, 86, 70, 80, 289])
        meta_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                    ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                    ("SPAN", (1, 1), (5, 1)),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        elements.append(meta_table)
        elements.append(Spacer(1, 10))

        if not assets:
            empty_table = Table(
                [[Paragraph("No assets matched the selected export criteria.", empty_style)]],
                colWidths=[785],
            )
            empty_table.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                        ("TOPPADDING", (0, 0), (-1, -1), 18),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 18),
                        ("LEFTPADDING", (0, 0), (-1, -1), 14),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 14),
                    ]
                )
            )
            elements.append(empty_table)
        else:
            # 9 balanced print-friendly columns summing to 785 pt (Landscape A4 usable = 785.89 pt)
            col_headers = [
                "Asset Code",
                "Asset Name",
                "Status",
                "Level",
                "Criticality",
                "Category",
                "Location",
                "Department",
                "Model / Serial",
            ]
            col_widths = [78, 135, 72, 66, 58, 96, 100, 82, 98]

            table_data: list[list[Any]] = [
                [Paragraph(xml_escape(h), header_cell_style) for h in col_headers]
            ]

            for asset in assets:
                row = self._extract_row_data(asset)
                status_text = self._format_pdf_enum_label(str(row["status"]))
                if row["is_archived"] == "YES":
                    status_text = f"{status_text} (Archived)"

                loc_code = str(row["location_code"]).strip()
                loc_name = str(row["location_name"]).strip()
                if loc_code and loc_name:
                    location_text = f"{loc_code} — {loc_name}"
                elif loc_name or loc_code:
                    location_text = loc_name or loc_code
                else:
                    location_text = "—"

                dept_text = str(row["department_name"]).strip() or "—"
                cat_text = str(row["category_name"]).strip() or "Unassigned"

                mfg = str(row["manufacturer"]).strip()
                mdl = str(row["model"]).strip()
                serial = str(row["serial_number"]).strip()
                ident_lines: list[str] = []
                mfg_mdl = " ".join(p for p in (mfg, mdl) if p)
                if mfg_mdl:
                    ident_lines.append(xml_escape(mfg_mdl))
                if serial:
                    ident_lines.append(f"S/N: {xml_escape(serial)}")
                ident_html = "<br/>".join(ident_lines) if ident_lines else "—"

                table_data.append(
                    [
                        Paragraph(xml_escape(str(row["asset_code"])), code_cell_style),
                        Paragraph(xml_escape(str(row["name"])), name_cell_style),
                        Paragraph(xml_escape(status_text), body_cell_style),
                        Paragraph(
                            xml_escape(self._format_pdf_enum_label(str(row["asset_level"]))),
                            body_cell_style,
                        ),
                        Paragraph(
                            xml_escape(self._format_pdf_enum_label(str(row["criticality_rating"]))),
                            body_cell_style,
                        ),
                        Paragraph(xml_escape(cat_text), body_cell_style),
                        Paragraph(xml_escape(location_text), body_cell_style),
                        Paragraph(xml_escape(dept_text), body_cell_style),
                        Paragraph(ident_html, body_cell_style),
                    ]
                )

            register_table = LongTable(table_data, colWidths=col_widths, repeatRows=1)
            register_table.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                        ("LINEBELOW", (0, 0), (-1, 0), 1.0, colors.HexColor("#0F172A")),
                        ("LINEBELOW", (0, 1), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("TOPPADDING", (0, 0), (-1, 0), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                        ("TOPPADDING", (0, 1), (-1, -1), 5),
                        ("BOTTOMPADDING", (0, 1), (-1, -1), 5),
                        ("LEFTPADDING", (0, 0), (-1, -1), 5),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ]
                )
            )
            elements.append(register_table)

        doc.build(elements, canvasmaker=_NumberedCanvas)
        return output.getvalue()
