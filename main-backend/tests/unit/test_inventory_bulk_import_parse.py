"""Unit tests for inventory bulk-import CSV/XLSX parsing helpers."""

from __future__ import annotations

import io

import openpyxl

from app.modules.inventory.services.export_import_service import (
    _import_file_kind,
    _parse_csv_rows,
    _parse_xlsx_rows,
)


def _xlsx_bytes() -> bytes:
    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.append(["material_name", "category_name", "opening_stock_quantity"])
    sheet.append(["Soft Face Mallet", "tools", 4])
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def test_import_file_kind_accepts_csv_and_xlsx() -> None:
    xlsx = _xlsx_bytes()
    assert _import_file_kind("materials.csv", b"material_name,category_name\n") == "csv"
    assert _import_file_kind("materials.xlsx", xlsx) == "xlsx"
    assert _import_file_kind("materials.bin", xlsx) == "xlsx"
    assert _import_file_kind("materials.txt", b"hello") is None


def test_parse_xlsx_rows_reads_headers_and_numeric_cells() -> None:
    headers, rows, errors = _parse_xlsx_rows(_xlsx_bytes())
    assert errors == []
    assert headers == ["material_name", "category_name", "opening_stock_quantity"]
    assert rows == [
        {
            "material_name": "Soft Face Mallet",
            "category_name": "tools",
            "opening_stock_quantity": "4",
        }
    ]


def test_parse_csv_rows_strips_values() -> None:
    headers, rows, errors = _parse_csv_rows(
        b"material_name,category_name\n Soft Face Mallet , TOOLS \n"
    )
    assert errors == []
    assert headers == ["material_name", "category_name"]
    assert rows[0]["category_name"] == "TOOLS"
