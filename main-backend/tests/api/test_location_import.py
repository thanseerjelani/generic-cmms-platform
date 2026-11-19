"""Integration tests for Location Bulk Import Engine & Template Services (Milestone 9 Phase 4).

Tests execute against cmms_test and verify Stages 4A through 4D:
1. Template endpoints (CSV and XLSX formats, headers, Content-Disposition, MIME types).
2. Parser security, encoding, BOM, formulas, macros, limits, corrupted files.
3. Hierarchy resolution, V1.2 earlier-row rule, cycle detection with graphlib.TopologicalSorter.
4. Field validation, code generation modes (AUTO vs MANUAL), barcodes, timezones, departments.
5. RBAC and Stage 3F location scope enforcement (restricted root prohibition, in-scope parents).
6. Stateless dry-run non-mutation guarantee and 1,000-row benchmarks.
7. Atomic single-transaction commit, parent-first order, per-node & batch audit logs.
8. Replay prevention with PostgreSQL advisory locks, token security, and concurrency.
"""

from __future__ import annotations

import asyncio
import csv
import io
import time
import zipfile
from uuid import UUID, uuid4

import openpyxl
import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.security import encode_access_token
from app.modules.identity.models import AuditLog, User
from app.modules.locations.models.location import Location
from tests.api.test_access_control import _setup_active_admin
from tests.api.test_authorization_matrix import _create_active_user
from tests.conftest import make_test_settings

CANONICAL_HEADERS = [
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


def _build_csv(headers: list[str], rows: list[list[str]], bom: bool = False) -> bytes:
    """Build CSV byte content."""
    s = io.StringIO()
    if bom:
        s.write("\ufeff")
    writer = csv.writer(s, lineterminator="\r\n")
    writer.writerow(headers)
    for r in rows:
        writer.writerow(r)
    return s.getvalue().encode("utf-8")


def _build_xlsx(headers: list[str], rows: list[list[str]], sheet_name: str = "Locations") -> bytes:
    """Build XLSX byte content."""
    wb = openpyxl.Workbook()
    ws = wb.active
    if ws is None:
        ws = wb.create_sheet(title=sheet_name)
    else:
        ws.title = sheet_name
    ws.append(headers)
    for r in rows:
        ws.append(r)
    out = io.BytesIO()
    wb.save(out)
    wb.close()
    return out.getvalue()


def _build_xlsx_with_cached_formula(
    headers: list[str],
    rows: list[list[str]],
    sheet_name: str = "Locations",
    cached_val: str = "42",
) -> bytes:
    """Build XLSX byte content with a formula cell containing an injected cached <v> result."""
    base_bytes = _build_xlsx(headers, rows, sheet_name=sheet_name)
    buf_out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(base_bytes), "r") as zf_in:
        with zipfile.ZipFile(buf_out, "w") as zf_out:
            for item in zf_in.infolist():
                data = zf_in.read(item.filename)
                if item.filename.startswith("xl/worksheets/sheet"):
                    xml_str = data.decode("utf-8")
                    if "<v />" in xml_str:
                        xml_str = xml_str.replace("<v />", f"<v>{cached_val}</v>")
                    elif "</f>" in xml_str and "<v>" not in xml_str:
                        xml_str = xml_str.replace("</f>", f"</f><v>{cached_val}</v>")
                    data = xml_str.encode("utf-8")
                zf_out.writestr(item, data)
    return buf_out.getvalue()


async def _get_admin_user(email: str) -> User:
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(select(User).where(User.email == email))
        return res.scalar_one()


async def _create_test_user_with_role(
    email: str, org_id: UUID, role_code: str = "TECHNICIAN"
) -> tuple[User, str]:
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        user_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :email, :email, 'Import Test User', 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {"id": user_id, "org_id": org_id, "email": email.lower()},
        )
        res_role = await session.execute(
            text("SELECT id FROM core.roles WHERE code = :code"),
            {"code": role_code},
        )
        role_id = res_role.scalar_one()
        await session.execute(
            text(
                """
                INSERT INTO core.user_roles (user_id, role_id)
                VALUES (:user_id, :role_id);
                """
            ),
            {"user_id": user_id, "role_id": role_id},
        )
        await session.commit()
        res_user = await session.execute(select(User).where(User.id == user_id))
        user = res_user.scalar_one()
        token = encode_access_token(user.id, settings)
        return user, token


async def _create_test_department(org_id: UUID, code: str, name: str) -> UUID:
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        dept_id = uuid4()
        await session.execute(
            text(
                """
                INSERT INTO core.departments (
                    id, organization_id, department_code, name, status, created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :name, 'ACTIVE', now(), now()
                );
                """
            ),
            {"id": dept_id, "org_id": org_id, "code": code, "name": name},
        )
        await session.commit()
        return dept_id


# ══════════════════════════════════════════════════════════════════════════════
# 1. TEMPLATE ENDPOINTS (Stage 4A)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_download_template_csv_default(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    res = await real_db_client.get(
        "/api/v1/locations/import/template",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res.status_code == 200
    assert "text/csv" in res.headers["content-type"]
    assert 'filename="locations_template.csv"' in res.headers["content-disposition"]
    reader = csv.reader(io.StringIO(res.text))
    headers = next(reader)
    assert headers == CANONICAL_HEADERS


@pytest.mark.asyncio
async def test_download_template_xlsx(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    res = await real_db_client.get(
        "/api/v1/locations/import/template?format=xlsx",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res.status_code == 200
    assert "spreadsheetml.sheet" in res.headers["content-type"]
    assert 'filename="locations_template.xlsx"' in res.headers["content-disposition"]
    wb = openpyxl.load_workbook(io.BytesIO(res.content))
    assert "Locations" in wb.sheetnames
    ws = wb["Locations"]
    headers = [cell.value for cell in ws[1]]
    assert headers == CANONICAL_HEADERS


@pytest.mark.asyncio
async def test_download_template_invalid_format_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    res = await real_db_client.get(
        "/api/v1/locations/import/template?format=pdf",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert res.status_code == 422


@pytest.mark.asyncio
async def test_download_template_unauthorized(real_db_client: AsyncClient) -> None:
    res = await real_db_client.get("/api/v1/locations/import/template")
    assert res.status_code == 401


# ══════════════════════════════════════════════════════════════════════════════
# 2. PARSER SECURITY & SYNTAX (Stage 4A)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_parser_valid_csv(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    csv_bytes = _build_csv(
        CANONICAL_HEADERS,
        [
            [
                "PLT-A",
                "Plant Alpha",
                "PLANT",
                "",
                "ACTIVE",
                "Desc",
                "Addr",
                "Asia/Kolkata",
                "",
                "BC1001",
            ]
        ],
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("import.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    if not data["can_commit"]:
        print("\nDEBUG ERRORS:", data["errors"])
    assert data["can_commit"] is True
    assert data["total_rows"] == 1
    assert data["total_valid_rows"] == 1
    assert data["total_invalid_rows"] == 0
    assert data["validation_token"] is not None


@pytest.mark.asyncio
async def test_parser_valid_xlsx(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    xlsx_bytes = _build_xlsx(
        CANONICAL_HEADERS,
        [
            [
                "PLT-B",
                "Plant Beta",
                "PLANT",
                "",
                "ACTIVE",
                "Desc",
                "Addr",
                "Asia/Kolkata",
                "",
                "BC1002",
            ]
        ],
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={
            "file": (
                "import.xlsx",
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert res.status_code == 200
    data = res.json()
    if not data["can_commit"]:
        print("\nDEBUG ERRORS:", data["errors"])
    assert data["can_commit"] is True
    assert data["source_format"] == "xlsx"
    assert data["total_rows"] == 1
    assert data["validation_token"] is not None


@pytest.mark.asyncio
async def test_parser_utf8_bom_csv(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    csv_bytes = _build_csv(
        CANONICAL_HEADERS,
        [["PLT-C", "Plant Charlie", "PLANT", "", "ACTIVE", "", "", "", "", ""]],
        bom=True,
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("import_bom.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    assert res.json()["can_commit"] is True


@pytest.mark.asyncio
async def test_parser_missing_canonical_header(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    incomplete_headers = [h for h in CANONICAL_HEADERS if h != "barcode_value"]
    csv_bytes = _build_csv(
        incomplete_headers, [["PLT-D", "Plant Delta", "PLANT", "", "ACTIVE", "", "", "", ""]]
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("missing_header.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "MISSING_HEADER" for e in data["errors"])


@pytest.mark.asyncio
async def test_parser_extra_header(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    extra_headers = [*CANONICAL_HEADERS, "extra_col"]
    csv_bytes = _build_csv(
        extra_headers, [["PLT-E", "Plant Echo", "PLANT", "", "ACTIVE", "", "", "", "", "", "val"]]
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("extra_header.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "INVALID_HEADER" for e in data["errors"])


@pytest.mark.asyncio
async def test_parser_duplicate_header(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    dup_headers = [*CANONICAL_HEADERS[:-1], "name"]
    csv_bytes = _build_csv(
        dup_headers,
        [["PLT-F", "Plant Foxtrot", "PLANT", "", "ACTIVE", "", "", "", "", "Plant Again"]],
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("dup_header.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "DUPLICATE_HEADER" for e in data["errors"])


@pytest.mark.asyncio
async def test_parser_formula_cells_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    xlsx_bytes = _build_xlsx(
        CANONICAL_HEADERS,
        [["PLT-G", "=HYPERLINK('http://evil.com')", "PLANT", "", "ACTIVE", "", "", "", "", ""]],
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={
            "file": (
                "formula.xlsx",
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "FORMULA_CELL_FORBIDDEN" for e in data["errors"])


@pytest.mark.asyncio
async def test_parser_xlsx_formula_with_cached_results(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    xlsx_bytes = _build_xlsx_with_cached_formula(
        CANONICAL_HEADERS,
        [["PLT-CACHED", "=1+1", "PLANT", "", "ACTIVE", "", "", "", "", ""]],
        cached_val="2",
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={
            "file": (
                "formula_cached.xlsx",
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "FORMULA_CELL_FORBIDDEN" for e in data["errors"])
    formula_issue = next(e for e in data["errors"] if e["error_code"] == "FORMULA_CELL_FORBIDDEN")
    assert formula_issue["field_name"] == "name"
    assert "formula" in formula_issue["message"].lower()


@pytest.mark.asyncio
async def test_parser_xlsx_formula_without_cached_results(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    xlsx_bytes = _build_xlsx(
        CANONICAL_HEADERS,
        [["PLT-NOCACHE", "=SUM(1,2)", "PLANT", "", "ACTIVE", "", "", "", "", ""]],
    )
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={
            "file": (
                "formula_nocache.xlsx",
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "FORMULA_CELL_FORBIDDEN" for e in data["errors"])
    formula_issue = next(e for e in data["errors"] if e["error_code"] == "FORMULA_CELL_FORBIDDEN")
    assert formula_issue["field_name"] == "name"


@pytest.mark.asyncio
async def test_parser_macro_xlsm_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    # Upload with .xlsm extension
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={
            "file": (
                "evil.xlsm",
                b"PK\x03\x04dummycontent",
                "application/vnd.ms-excel.sheet.macroEnabled.12",
            )
        },
    )
    assert res.status_code == 422


@pytest.mark.asyncio
async def test_parser_corrupted_workbook_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={
            "file": (
                "corrupted.xlsx",
                b"not-a-valid-zip-file",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "INVALID_WORKBOOK" for e in data["errors"])


# ══════════════════════════════════════════════════════════════════════════════
# 3. HIERARCHY, CYCLE DETECTION & V1.2 ORDER (Stage 4B)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_hierarchy_earlier_in_file_parent(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["PLT-P1", "Parent Plant", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["BLD-C1", "Child Building", "BUILDING", "PLT-P1", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("valid_hierarchy.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    if not data["can_commit"]:
        print("\nDEBUG ERRORS:", data["errors"])
    assert data["can_commit"] is True
    assert data["execution_order"] == ["PLT-P1", "BLD-C1"]


@pytest.mark.asyncio
async def test_hierarchy_later_row_parent_rejected_under_v1_2(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    # Child row 2 references parent at row 3 (forward reference)
    rows = [
        ["BLD-C2", "Child Building", "BUILDING", "PLT-P2", "ACTIVE", "", "", "", "", ""],
        ["PLT-P2", "Parent Plant", "PLANT", "", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("forward_ref.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    errs = [e for e in data["errors"] if e["error_code"] == "PARENT_MUST_PRECEDE_CHILD"]
    assert len(errs) > 0
    assert errs[0]["row_number"] == 2


@pytest.mark.asyncio
async def test_hierarchy_self_reference_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["PLT-SELF", "Self Location", "PLANT", "PLT-SELF", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("self_ref.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "SELF_REFERENCE" for e in data["errors"])


@pytest.mark.asyncio
async def test_hierarchy_circular_reference_two_rows(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["LOC-C1", "Loop 1", "BUILDING", "LOC-C2", "ACTIVE", "", "", "", "", ""],
        ["LOC-C2", "Loop 2", "BUILDING", "LOC-C1", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("cycle.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    errs = [e for e in data["errors"] if e["error_code"] == "CIRCULAR_REFERENCE"]
    assert len(errs) >= 2


@pytest.mark.asyncio
async def test_hierarchy_multi_row_cycle_reporting(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["LOC-X", "Node X", "BUILDING", "LOC-Z", "ACTIVE", "", "", "", "", ""],
        ["LOC-Y", "Node Y", "BUILDING", "LOC-X", "ACTIVE", "", "", "", "", ""],
        ["LOC-Z", "Node Z", "BUILDING", "LOC-Y", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("multi_cycle.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    errs = [e for e in data["errors"] if e["error_code"] == "CIRCULAR_REFERENCE"]
    assert len(errs) >= 3


@pytest.mark.asyncio
async def test_hierarchy_unknown_db_parent(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        [
            "BLD-U",
            "Building with unknown parent",
            "BUILDING",
            "NON_EXISTENT_PARENT",
            "ACTIVE",
            "",
            "",
            "",
            "",
            "",
        ],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("unknown_parent.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "UNKNOWN_PARENT" for e in data["errors"])


@pytest.mark.asyncio
async def test_hierarchy_invalid_root_type(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    # BUILDING is not allowed as a root type by default in M9
    rows = [
        ["BLD-ROOT", "Root Building", "BUILDING", "", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("invalid_root.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "NOT_ROOT_TYPE" for e in data["errors"])


@pytest.mark.asyncio
async def test_hierarchy_invalid_type_transition(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    # SITE cannot have SITE as child
    rows = [
        ["PLT-ROOT", "Plant Root", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["PLT-CHILD", "Child Plant", "PLANT", "PLT-ROOT", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("invalid_transition.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "INVALID_TYPE_TRANSITION" for e in data["errors"])


# ══════════════════════════════════════════════════════════════════════════════
# 4. FIELD, CODE, BARCODE & DEPARTMENT VALIDATION (Stage 4B)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_validation_duplicate_code_in_file(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["PLT-DUP", "Plant 1", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["PLT-DUP", "Plant 2", "PLANT", "", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("dup_code.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    errs = [e for e in data["errors"] if e["error_code"] == "DUPLICATE_LOCATION_CODE"]
    assert len(errs) == 2


@pytest.mark.asyncio
async def test_validation_duplicate_barcode_in_file(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["PLT-BC1", "Plant 1", "PLANT", "", "ACTIVE", "", "", "", "", "BC-SAME"],
        ["PLT-BC2", "Plant 2", "PLANT", "", "ACTIVE", "", "", "", "", "BC-SAME"],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("dup_bc.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    errs = [e for e in data["errors"] if e["error_code"] == "DUPLICATE_BARCODE"]
    assert len(errs) == 2


@pytest.mark.asyncio
async def test_validation_invalid_status_and_archived(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["PLT-S1", "Plant Archived", "PLANT", "", "ARCHIVED", "", "", "", "", ""],
        ["PLT-S2", "Plant Bad Status", "PLANT", "", "PENDING", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bad_status.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "ARCHIVED_STATUS_NOT_ALLOWED" for e in data["errors"])
    assert any(e["error_code"] == "INVALID_STATUS" for e in data["errors"])


@pytest.mark.asyncio
async def test_validation_invalid_timezone(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        ["PLT-TZ", "Plant Bad TZ", "PLANT", "", "ACTIVE", "", "", "Mars/Phobos", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bad_tz.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "INVALID_TIMEZONE" for e in data["errors"])


@pytest.mark.asyncio
async def test_validation_unknown_department(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        [
            "PLT-DEPT",
            "Plant Unknown Dept",
            "PLANT",
            "",
            "ACTIVE",
            "",
            "",
            "",
            "NON_EXISTENT_DEPT",
            "",
        ],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bad_dept.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["can_commit"] is False
    assert any(e["error_code"] == "UNKNOWN_DEPARTMENT" for e in data["errors"])


# ══════════════════════════════════════════════════════════════════════════════
# 5. SCOPE & RBAC ENFORCEMENT (Stage 4B)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_restricted_user_cannot_import_root_locations(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    admin_user = await _get_admin_user(admin["email"])
    org_id = admin_user.organization_id

    # Create test user
    tech_user, tech_token = await _create_test_user_with_role(
        "tech_restricted@import-test.com", org_id, "TECHNICIAN"
    )

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    custom_role_id = uuid4()
    site_id = uuid4()
    try:
        async with session_factory() as session:
            # Grant locations.import via custom role (leaves system roles untouched)
            await session.execute(
                text(
                    """
                    INSERT INTO core.roles (id, organization_id, code, name, is_system)
                    VALUES (:id, :org_id, 'IMPORT_RESTRICTED_1', 'Import Restricted Role', FALSE);
                    """
                ),
                {"id": custom_role_id, "org_id": org_id},
            )
            await session.execute(
                text(
                    """
                    INSERT INTO core.role_permissions (role_id, permission_id)
                    SELECT :id, id FROM core.permissions WHERE code = 'locations.import';
                    """
                ),
                {"id": custom_role_id},
            )
            await session.execute(
                text(
                    """
                    INSERT INTO core.user_roles (user_id, role_id)
                    VALUES (:user_id, :id);
                    """
                ),
                {"id": custom_role_id, "user_id": tech_user.id},
            )
            # Assign a specific location scope to tech_user (making them RESTRICTED)
            await session.execute(
                text(
                    """
                    INSERT INTO core.locations (
                        id, location_code, name, location_type_id,
                        status, version, created_by_user_id, updated_by_user_id,
                        created_at, updated_at
                    ) VALUES (
                        :id, 'PLT-AUTH', 'Authorized Parent Plant',
                        (SELECT id FROM core.location_types WHERE code = 'PLANT'),
                        'ACTIVE', 1, :actor_id, :actor_id, now(), now()
                    );
                    """
                ),
                {"id": site_id, "actor_id": admin_user.id},
            )
            await session.execute(
                text(
                    """
                    INSERT INTO core.user_location_scopes (user_id, location_id, created_at)
                    VALUES (:user_id, :loc_id, now());
                    """
                ),
                {"user_id": tech_user.id, "loc_id": site_id},
            )
            await session.commit()

        # Restricted user attempts to import a root location
        rows = [
            ["PLT-NEW-ROOT", "Forbidden Root", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ]
        csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
        res = await real_db_client.post(
            "/api/v1/locations/import/validate",
            headers={"Authorization": f"Bearer {tech_token}"},
            files={"file": ("restricted_root.csv", csv_bytes, "text/csv")},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["can_commit"] is False
        assert any(e["error_code"] == "RESTRICTED_ROOT_FORBIDDEN" for e in data["errors"])
    finally:
        async with session_factory() as session:
            await session.execute(
                text("DELETE FROM core.role_permissions WHERE role_id = :id;"),
                {"id": custom_role_id},
            )
            await session.execute(
                text("DELETE FROM core.user_roles WHERE role_id = :id;"),
                {"id": custom_role_id},
            )
            await session.execute(
                text("DELETE FROM core.roles WHERE id = :id;"),
                {"id": custom_role_id},
            )
            await session.commit()


@pytest.mark.asyncio
async def test_restricted_user_succeeds_under_in_scope_parent(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    admin_user = await _get_admin_user(admin["email"])
    org_id = admin_user.organization_id

    tech_user, tech_token = await _create_test_user_with_role(
        "tech_scope_ok@import-test.com", org_id, "TECHNICIAN"
    )

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    custom_role_id = uuid4()
    site_id = uuid4()
    try:
        async with session_factory() as session:
            # Grant locations.import via custom role (leaves system roles untouched)
            await session.execute(
                text(
                    """
                    INSERT INTO core.roles (id, organization_id, code, name, is_system)
                    VALUES (:id, :org_id, 'IMPORT_RESTRICTED_2', 'Import Restricted Role 2', FALSE);
                    """
                ),
                {"id": custom_role_id, "org_id": org_id},
            )
            await session.execute(
                text(
                    """
                    INSERT INTO core.role_permissions (role_id, permission_id)
                    SELECT :id, id FROM core.permissions WHERE code = 'locations.import';
                    """
                ),
                {"id": custom_role_id},
            )
            await session.execute(
                text(
                    """
                    INSERT INTO core.user_roles (user_id, role_id)
                    VALUES (:user_id, :id);
                    """
                ),
                {"id": custom_role_id, "user_id": tech_user.id},
            )
            await session.execute(
                text(
                    """
                    INSERT INTO core.locations (
                        id, location_code, name, location_type_id,
                        status, version, created_by_user_id, updated_by_user_id,
                        created_at, updated_at
                    ) VALUES (
                        :id, 'PLT-MY-ZONE', 'My Assigned Site',
                        (SELECT id FROM core.location_types WHERE code = 'PLANT'),
                        'ACTIVE', 1, :actor_id, :actor_id, now(), now()
                    );
                    """
                ),
                {"id": site_id, "actor_id": admin_user.id},
            )
            await session.execute(
                text(
                    """
                    INSERT INTO core.user_location_scopes (user_id, location_id, created_at)
                    VALUES (:user_id, :loc_id, now());
                    """
                ),
                {"user_id": tech_user.id, "loc_id": site_id},
            )
            await session.commit()

        # Restricted user imports child under assigned site with AUTO code
        rows = [
            ["", "In-scope Building", "BUILDING", "PLT-MY-ZONE", "ACTIVE", "", "", "", "", ""],
        ]
        csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
        res = await real_db_client.post(
            "/api/v1/locations/import/validate",
            headers={"Authorization": f"Bearer {tech_token}"},
            files={"file": ("child_in_scope.csv", csv_bytes, "text/csv")},
        )
        assert res.status_code == 200
        data = res.json()
        if not data["can_commit"]:
            print("\nDEBUG ERRORS:", data["errors"])
        assert data["can_commit"] is True
        assert data["validation_token"] is not None
    finally:
        async with session_factory() as session:
            await session.execute(
                text("DELETE FROM core.role_permissions WHERE role_id = :id;"),
                {"id": custom_role_id},
            )
            await session.execute(
                text("DELETE FROM core.user_roles WHERE role_id = :id;"),
                {"id": custom_role_id},
            )
            await session.execute(
                text("DELETE FROM core.roles WHERE id = :id;"),
                {"id": custom_role_id},
            )
            await session.commit()


# ══════════════════════════════════════════════════════════════════════════════
# 6. DRY-RUN NON-MUTATION & 1,000-ROW BENCHMARKS (Stage 4B)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_dry_run_non_mutation_guarantee(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    # Count locations, audit logs, and get sequence val before dry run
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        locs_before = (
            await session.execute(text("SELECT count(*) FROM core.locations"))
        ).scalar_one()
        audit_before = (
            await session.execute(text("SELECT count(*) FROM core.audit_logs"))
        ).scalar_one()
        seq_before = (
            await session.execute(text("SELECT last_value FROM core.location_code_seq"))
        ).scalar_one()

    rows = [
        ["PLT-TEST-1", "Test Site", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["BLD-TEST-1", "Test Building", "BUILDING", "PLT-TEST-1", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("dry_run.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    assert res.json()["can_commit"] is True

    # Assert database state is completely unchanged
    async with session_factory() as session:
        locs_after = (
            await session.execute(text("SELECT count(*) FROM core.locations"))
        ).scalar_one()
        audit_after = (
            await session.execute(text("SELECT count(*) FROM core.audit_logs"))
        ).scalar_one()
        seq_after = (
            await session.execute(text("SELECT last_value FROM core.location_code_seq"))
        ).scalar_one()

    assert locs_after == locs_before
    assert audit_after == audit_before
    assert seq_after == seq_before


@pytest.mark.asyncio
async def test_dry_run_1000_row_csv_benchmark(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    # Generate 1,000 valid rows: 1 root site, followed by 999 child buildings
    rows = [["PLT-BIG", "Mega Site", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    for i in range(1, 1000):
        rows.append(
            [f"BLD-{i:04d}", f"Building {i}", "BUILDING", "PLT-BIG", "ACTIVE", "", "", "", "", ""]
        )

    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    t0 = time.perf_counter()
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("benchmark_1000.csv", csv_bytes, "text/csv")},
    )
    elapsed = time.perf_counter() - t0

    assert res.status_code == 200
    data = res.json()
    if not data["can_commit"]:
        print("\nDEBUG ERRORS:", data["errors"])
    assert data["can_commit"] is True
    assert data["total_rows"] == 1000
    assert data["total_valid_rows"] == 1000
    assert data["validation_token"] is not None
    # 1,000 rows validated in memory & batched DB lookup typically < 3 seconds
    print(f"\n[BENCHMARK] 1,000-row CSV dry-run elapsed time: {elapsed:.3f}s")


@pytest.mark.asyncio
async def test_dry_run_1000_row_xlsx_benchmark(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows = [["PLT-XLSX-BIG", "Mega XLSX Site", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    for i in range(1, 1000):
        rows.append(
            [
                f"XLSX-BLD-{i:04d}",
                f"Building {i}",
                "BUILDING",
                "PLT-XLSX-BIG",
                "ACTIVE",
                "",
                "",
                "",
                "",
                "",
            ]
        )

    xlsx_bytes = _build_xlsx(CANONICAL_HEADERS, rows)

    t0 = time.perf_counter()
    res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={
            "file": (
                "benchmark_1000.xlsx",
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    elapsed = time.perf_counter() - t0

    assert res.status_code == 200
    data = res.json()
    if not data["can_commit"]:
        print("\nDEBUG ERRORS:", data["errors"])
    assert data["can_commit"] is True
    assert data["total_rows"] == 1000
    assert data["total_valid_rows"] == 1000
    assert data["validation_token"] is not None
    print(f"\n[BENCHMARK] 1,000-row XLSX dry-run elapsed time: {elapsed:.3f}s")


# ══════════════════════════════════════════════════════════════════════════════
# 7. COMMIT & REPLAY PREVENTION (Stage 4C)
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_commit_valid_import_creates_locations_and_audit(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [
        [
            "PLT-EXEC1",
            "Plant Execution 1",
            "PLANT",
            "",
            "ACTIVE",
            "Desc",
            "Address",
            "Asia/Kolkata",
            "",
            "BC-EXEC-1",
        ],
        [
            "BLD-EXEC1",
            "Building Execution 1",
            "BUILDING",
            "PLT-EXEC1",
            "ACTIVE",
            "",
            "",
            "",
            "",
            "BC-EXEC-2",
        ],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    # 1. Dry run
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("exec.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    v_data = v_res.json()
    assert v_data["can_commit"] is True
    token = v_data["validation_token"]

    # 2. Commit
    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("exec.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 201
    c_data = c_res.json()
    assert c_data["total_rows"] == 2
    assert c_data["created_locations"] == 2
    assert c_data["root_locations"] == 1
    assert c_data["child_locations"] == 1
    assert c_data["audit_correlation_id"] is not None

    # Verify database persistence & audit trail
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        # Check locations exist
        res_loc = await session.execute(
            select(Location).where(Location.location_code.in_(["PLT-EXEC1", "BLD-EXEC1"]))
        )
        locs = list(res_loc.scalars().all())
        assert len(locs) == 2
        plant_loc = next(item for item in locs if item.location_code == "PLT-EXEC1")
        bld_loc = next(item for item in locs if item.location_code == "BLD-EXEC1")
        assert bld_loc.parent_location_id == plant_loc.id

        # Check audit trail: 2 LOCATION_CREATED + 1 LOCATION_IMPORT_COMMITTED
        res_created = await session.execute(
            select(AuditLog).where(
                AuditLog.event_code == "LOCATION_CREATED",
                AuditLog.target_id.in_([plant_loc.id, bld_loc.id]),
            )
        )
        created_logs = list(res_created.scalars().all())
        assert len(created_logs) == 2

        res_batch = await session.execute(
            select(AuditLog).where(
                AuditLog.event_code == "LOCATION_IMPORT_COMMITTED",
                AuditLog.target_id == UUID(c_data["import_batch_id"]),
            )
        )
        batch_log = res_batch.scalar_one()
        assert batch_log.metadata_["created_rows"] == 2


@pytest.mark.asyncio
async def test_commit_token_replay_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [["PLT-REPLAY", "Replay Site", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    # 1. Validate
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("replay.csv", csv_bytes, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    # 2. First commit succeeds
    c1 = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("replay.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c1.status_code == 201

    # 3. Second commit with same token is rejected with 409 Conflict
    c2 = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("replay.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c2.status_code == 409
    assert "already been consumed" in c2.text.lower()


@pytest.mark.asyncio
async def test_commit_concurrent_token_reuse_serializes(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [["PLT-CONC", "Concurrent Site", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    # Validate
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("conc.csv", csv_bytes, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    # Launch two simultaneous commit requests
    task1 = real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("conc.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    task2 = real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("conc.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )

    r1, r2 = await asyncio.gather(task1, task2)

    statuses = {r1.status_code, r2.status_code}
    # Exactly one 201 and one 409 Conflict
    assert 201 in statuses
    assert 409 in statuses


@pytest.mark.asyncio
async def test_commit_tampered_or_wrong_file_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows1 = [["PLT-F1", "Plant File 1", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_bytes1 = _build_csv(CANONICAL_HEADERS, rows1)

    # Validate file 1
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("f1.csv", csv_bytes1, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    # Attempt to commit with modified file 2
    rows2 = [["PLT-F2", "Plant File 2", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_bytes2 = _build_csv(CANONICAL_HEADERS, rows2)

    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("f2.csv", csv_bytes2, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 422
    assert "file content does not match" in c_res.text.lower()


@pytest.mark.asyncio
async def test_commit_wrong_actor_token_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    admin_user = await _get_admin_user(admin["email"])
    org_id = admin_user.organization_id

    # Create second admin/manager user
    _manager_user, manager_token = await _create_test_user_with_role(
        "mgr@import-test.com", org_id, "MANAGER"
    )

    rows = [["PLT-ACTOR", "Plant Actor", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    # Validate as admin
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("actor.csv", csv_bytes, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    # Attempt commit as manager with admin's token
    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {manager_token}"},
        files={"file": ("actor.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 422
    assert "different user" in c_res.text.lower()


@pytest.mark.asyncio
async def test_commit_live_db_state_change_detected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)
    rows = [["PLT-COLLIDE", "Collision Site", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    # Validate
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("collide.csv", csv_bytes, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    # Now, an external actor creates a location with code 'PLT-COLLIDE' before commit!
    admin_user = await _get_admin_user(admin["email"])
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id,
                    status, version, created_by_user_id, updated_by_user_id, created_at, updated_at
                ) VALUES (
                    :id, 'PLT-COLLIDE', 'Sneaky Interloper',
                    (SELECT id FROM core.location_types WHERE code = 'PLANT'),
                    'ACTIVE', 1, :actor_id, :actor_id, now(), now()
                );
                """
            ),
            {"id": uuid4(), "actor_id": admin_user.id},
        )
        await session.commit()

    # Commit now must detect the collision and abort with 409 Conflict
    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("collide.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 409
    assert (
        "inactive" in c_res.text.lower()
        or "current database state" in c_res.text.lower()
    )


# ══════════════════════════════════════════════════════════════════════════════
# 8. TARGETED FINAL HARDENING TESTS
# ══════════════════════════════════════════════════════════════════════════════


@pytest.mark.asyncio
async def test_name_length_160_valid_and_161_rejected(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    name_160 = "N" * 160
    name_161 = "N" * 161

    # 1. Test 160 characters (valid)
    rows_valid = [["PLT-160", name_160, "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_valid = _build_csv(CANONICAL_HEADERS, rows_valid)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("name160.csv", csv_valid, "text/csv")},
    )
    assert v_res.status_code == 200
    assert v_res.json()["can_commit"] is True

    # Commit 160-char location
    token = v_res.json()["validation_token"]
    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("name160.csv", csv_valid, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 201

    # Verify length in DB
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        loc = (
            await session.execute(
                select(Location).where(Location.location_code == "PLT-160")
            )
        ).scalar_one()
        assert len(loc.name) == 160

    # 2. Test 161 characters (rejected)
    rows_invalid = [["PLT-161", name_161, "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_invalid = _build_csv(CANONICAL_HEADERS, rows_invalid)
    v_res2 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("name161.csv", csv_invalid, "text/csv")},
    )
    assert v_res2.status_code == 200
    data2 = v_res2.json()
    assert data2["can_commit"] is False
    assert any(
        e["error_code"] == "MAX_LENGTH_EXCEEDED"
        and "160" in e["message"]
        for e in data2["errors"]
    )


@pytest.mark.asyncio
async def test_auto_code_format_matches_manual_creation(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    # 1. Fetch SITE type ID
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        res = await session.execute(
            text("SELECT id FROM core.location_types WHERE code = 'PLANT'")
        )
        site_type_id = str(res.scalar_one())

    # 2. Create location manually via Location API
    man_res = await real_db_client.post(
        "/api/v1/locations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "name": "Manual Creation Site",
            "location_type_id": site_type_id,
            "timezone": "Asia/Kolkata",
        },
    )
    assert man_res.status_code == 201, man_res.text
    manual_code = man_res.json()["location_code"]
    # Verify six-digit format LOC-000001
    import re
    assert re.match(r"^LOC-\d{6}$", manual_code)

    # 3. Check sequence value before dry run
    async with session_factory() as session:
        seq_before = (
            await session.execute(text("SELECT last_value FROM core.location_code_seq;"))
        ).scalar_one()

    # 4. Dry-run import with empty code in AUTO mode
    rows = [["", "Imported AUTO Site", "PLANT", "", "ACTIVE", "", "", "Asia/Kolkata", "", ""]]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("auto.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    token = v_res.json()["validation_token"]

    # Verify sequence was NOT consumed during dry run
    async with session_factory() as session:
        seq_after_dry = (
            await session.execute(text("SELECT last_value FROM core.location_code_seq;"))
        ).scalar_one()
    assert seq_after_dry == seq_before

    # 5. Commit import
    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("auto.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 201

    # Verify imported code matches six-digit format and strictly increments
    async with session_factory() as session:
        loc = (
            await session.execute(
                select(Location).where(Location.name == "Imported AUTO Site")
            )
        ).scalar_one()
        assert re.match(r"^LOC-\d{6}$", loc.location_code)
        # Verify it has same length (10 chars: LOC- + 6 digits)
        assert len(loc.location_code) == len(manual_code) == 10


@pytest.mark.asyncio
async def test_atomic_rollback_on_mid_batch_failure(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows = [
        ["PLT-RB1", "Plant Rollback 1", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["BLD-RB1", "Bld Rollback 1", "BUILDING", "PLT-RB1", "ACTIVE", "", "", "", "", ""],
        ["ROOM-RB1", "Room Rollback 1", "ROOM", "BLD-RB1", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("rb.csv", csv_bytes, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    # Monkeypatch LocationRepository.create_location to fail on 2nd location
    from app.modules.locations.repositories.location_repository import LocationRepository
    orig_create = LocationRepository.create_location
    call_count = 0

    async def fail_second(self, location):
        nonlocal call_count
        call_count += 1
        if call_count == 2:
            raise RuntimeError("Simulated mid-batch database failure")
        return await orig_create(self, location)

    LocationRepository.create_location = fail_second
    try:
        with pytest.raises(RuntimeError, match="Simulated mid-batch database failure"):
            await real_db_client.post(
                "/api/v1/locations/import/commit",
                headers={"Authorization": f"Bearer {admin['token']}"},
                files={"file": ("rb.csv", csv_bytes, "text/csv")},
                data={"validation_token": token},
            )
    finally:
        LocationRepository.create_location = orig_create

    # Verify zero locations and zero audits remain
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        cnt_loc = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE location_code IN ('PLT-RB1', 'BLD-RB1', 'ROOM-RB1')"
                )
            )
        ).scalar_one()
        assert cnt_loc == 0

        cnt_audit = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.audit_logs "
                    "WHERE event_code IN ('LOCATION_CREATED', 'LOCATION_IMPORT_COMMITTED') "
                    "AND target_type = 'location' "
                    "AND (metadata->>'location_code' IN ('PLT-RB1', 'BLD-RB1', 'ROOM-RB1'))"
                )
            )
        ).scalar_one()
        assert cnt_audit == 0


@pytest.mark.asyncio
async def test_atomic_rollback_on_per_location_audit_failure(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows = [
        ["PLT-AUD1", "Plant Audit 1", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["BLD-AUD1", "Bld Audit 1", "BUILDING", "PLT-AUD1", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("aud1.csv", csv_bytes, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    from app.modules.locations.repositories.location_repository import LocationRepository
    orig_audit = LocationRepository.record_audit_log

    async def fail_loc_audit(self, event_code: str, *args, **kwargs):
        if event_code == "LOCATION_CREATED":
            raise RuntimeError("Simulated audit disk error")
        return await orig_audit(self, event_code, *args, **kwargs)

    LocationRepository.record_audit_log = fail_loc_audit
    try:
        with pytest.raises(RuntimeError, match="Simulated audit disk error"):
            await real_db_client.post(
                "/api/v1/locations/import/commit",
                headers={"Authorization": f"Bearer {admin['token']}"},
                files={"file": ("aud1.csv", csv_bytes, "text/csv")},
                data={"validation_token": token},
            )
    finally:
        LocationRepository.record_audit_log = orig_audit

    # Verify zero locations and zero audits remain
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        cnt_loc = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE location_code IN ('PLT-AUD1', 'BLD-AUD1')"
                )
            )
        ).scalar_one()
        assert cnt_loc == 0

        cnt_audit = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.audit_logs "
                    "WHERE event_code = 'LOCATION_CREATED' "
                    "AND (metadata->>'location_code' IN ('PLT-AUD1', 'BLD-AUD1'))"
                )
            )
        ).scalar_one()
        assert cnt_audit == 0


@pytest.mark.asyncio
async def test_atomic_rollback_on_batch_audit_failure(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows = [
        ["PLT-AUD2", "Plant Audit 2", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["BLD-AUD2", "Bld Audit 2", "BUILDING", "PLT-AUD2", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("aud2.csv", csv_bytes, "text/csv")},
    )
    token = v_res.json()["validation_token"]

    from app.modules.locations.repositories.location_repository import LocationRepository
    orig_batch_audit = LocationRepository.record_audit_log

    async def fail_batch_audit(self, event_code: str, *args, **kwargs):
        if event_code == "LOCATION_IMPORT_COMMITTED":
            raise RuntimeError("Simulated batch audit failure")
        return await orig_batch_audit(self, event_code, *args, **kwargs)

    LocationRepository.record_audit_log = fail_batch_audit
    try:
        with pytest.raises(RuntimeError, match="Simulated batch audit failure"):
            await real_db_client.post(
                "/api/v1/locations/import/commit",
                headers={"Authorization": f"Bearer {admin['token']}"},
                files={"file": ("aud2.csv", csv_bytes, "text/csv")},
                data={"validation_token": token},
            )
    finally:
        LocationRepository.record_audit_log = orig_batch_audit

    # Verify zero locations and zero audits remain
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        cnt_loc = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE location_code IN ('PLT-AUD2', 'BLD-AUD2')"
                )
            )
        ).scalar_one()
        assert cnt_loc == 0

        cnt_audit = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.audit_logs "
                    "WHERE event_code IN ('LOCATION_CREATED', 'LOCATION_IMPORT_COMMITTED') "
                    "AND ("
                    "  metadata->>'location_code' IN ('PLT-AUD2', 'BLD-AUD2') "
                    "  OR metadata->>'jti' = :jti"
                    ")"
                ),
                {"jti": token[:16]},
            )
        ).scalar_one()
        assert cnt_audit == 0


@pytest.mark.asyncio
async def test_concurrent_imports_same_manual_code_serializes_and_rejects_second(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows1 = [["PLT-CONC-CODE", "Conc Plant 1", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    rows2 = [["PLT-CONC-CODE", "Conc Plant 2", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv1 = _build_csv(CANONICAL_HEADERS, rows1)
    csv2 = _build_csv(CANONICAL_HEADERS, rows2)

    v1 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("c1.csv", csv1, "text/csv")},
    )
    v2 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("c2.csv", csv2, "text/csv")},
    )
    t1 = v1.json()["validation_token"]
    t2 = v2.json()["validation_token"]
    assert t1 != t2

    # Launch commits concurrently
    req1 = real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("c1.csv", csv1, "text/csv")},
        data={"validation_token": t1},
    )
    req2 = real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("c2.csv", csv2, "text/csv")},
        data={"validation_token": t2},
    )
    resps = await asyncio.gather(req1, req2)
    statuses = sorted([r.status_code for r in resps])
    assert statuses == [201, 409]

    # Exactly 1 location exists
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE location_code = 'PLT-CONC-CODE'"
                )
            )
        ).scalar_one()
        assert cnt == 1


@pytest.mark.asyncio
async def test_concurrent_imports_same_barcode_serializes_and_rejects_second(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows1 = [["PLT-BC-1", "Plant BC 1", "PLANT", "", "ACTIVE", "", "", "", "", "BC-CONC-SHARED"]]
    rows2 = [["PLT-BC-2", "Plant BC 2", "PLANT", "", "ACTIVE", "", "", "", "", "BC-CONC-SHARED"]]
    csv1 = _build_csv(CANONICAL_HEADERS, rows1)
    csv2 = _build_csv(CANONICAL_HEADERS, rows2)

    v1 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bc1.csv", csv1, "text/csv")},
    )
    v2 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bc2.csv", csv2, "text/csv")},
    )
    t1 = v1.json()["validation_token"]
    t2 = v2.json()["validation_token"]

    req1 = real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bc1.csv", csv1, "text/csv")},
        data={"validation_token": t1},
    )
    req2 = real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("bc2.csv", csv2, "text/csv")},
        data={"validation_token": t2},
    )
    resps = await asyncio.gather(req1, req2)
    statuses = sorted([r.status_code for r in resps])
    assert statuses == [201, 409]

    # Exactly 1 barcode in DB
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE barcode_value = 'BC-CONC-SHARED'"
                )
            )
        ).scalar_one()
        assert cnt == 1


@pytest.mark.asyncio
async def test_concurrent_imports_parent_status_changed_during_commit_rejects(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)
    admin_user = await _get_admin_user(admin["email"])

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id,
                    status, version, created_by_user_id, updated_by_user_id, created_at, updated_at
                ) VALUES (
                    :id, 'PLT-ACTIVE-PARENT', 'Active Parent Plant',
                    (SELECT id FROM core.location_types WHERE code = 'PLANT'),
                    'ACTIVE', 1, :actor_id, :actor_id, now(), now()
                );
                """
            ),
            {"id": uuid4(), "actor_id": admin_user.id},
        )
        await session.commit()

    rows = [
        ["BLD-DEACT-P", "Bld Child", "BUILDING", "PLT-ACTIVE-PARENT", "ACTIVE", "", "", "", "", ""]
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("child.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    token = v_res.json()["validation_token"]

    # External actor deactivates parent before commit
    async with session_factory() as session:
        await session.execute(
            text(
                "UPDATE core.locations SET status = 'INACTIVE' "
                "WHERE location_code = 'PLT-ACTIVE-PARENT';"
            )
        )
        await session.commit()

    # Commit must reject because parent is no longer ACTIVE
    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("child.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 409
    assert (
        "inactive" in c_res.text.lower()
        or "current database state" in c_res.text.lower()
    )


@pytest.mark.asyncio
async def test_import_max_file_size_setting_configurable(real_db_client: AsyncClient) -> None:
    admin = await _setup_active_admin(real_db_client)

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        # Set location.import_max_file_size_mb = 1 in organization settings
        await session.execute(
            text(
                "UPDATE core.organization_settings SET settings_json = "
                "jsonb_set(COALESCE(settings_json, '{}'::jsonb), "
                "'{location.import_max_file_size_mb}', '1');"
            )
        )
        await session.commit()

    try:
        # Create a file slightly larger than 1 MB (1.1 MB)
        line = "PLT-BIG,Big Plant Name,SITE,,ACTIVE,,,Asia/Kolkata,,\r\n"
        repetitions = (1100 * 1024) // len(line)
        header = (
            "location_code,name,type_code,parent_code,status,"
            "description,address,timezone,department,barcode_value\r\n"
        )
        big_content = (header + (line * repetitions)).encode("utf-8")
        assert len(big_content) > 1024 * 1024

        res = await real_db_client.post(
            "/api/v1/locations/import/validate",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("big.csv", big_content, "text/csv")},
        )
        assert res.status_code == 422
        assert "exceeds maximum permitted size" in res.text.lower()
    finally:
        # Reset back to default 20 MB
        async with session_factory() as session:
            await session.execute(
                text(
                    "UPDATE core.organization_settings SET settings_json = "
                    "jsonb_set(COALESCE(settings_json, '{}'::jsonb), "
                    "'{location.import_max_file_size_mb}', '20');"
                )
            )
            await session.commit()


@pytest.mark.asyncio
async def test_concurrent_parent_deactivation_vs_import_commit_with_barriers(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)
    admin_user = await _get_admin_user(admin["email"])

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    parent_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id,
                    status, version, created_by_user_id, updated_by_user_id, created_at, updated_at
                ) VALUES (
                    :id, 'PLT-PAR-BARRIER', 'Parent For Barrier Test',
                    (SELECT id FROM core.location_types WHERE code = 'PLANT'),
                    'ACTIVE', 1, :actor_id, :actor_id, now(), now()
                );
                """
            ),
            {"id": parent_id, "actor_id": admin_user.id},
        )
        await session.commit()

    rows = [
        [
            "BLD-CH-BARRIER", "Child Barrier", "BUILDING",
            "PLT-PAR-BARRIER", "ACTIVE", "", "", "", "", "",
        ]
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("barrier_child.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    token = v_res.json()["validation_token"]

    barrier_import_locked = asyncio.Event()
    barrier_deactivate_called = asyncio.Event()

    from app.modules.locations.repositories.location_repository import LocationRepository

    orig_create = LocationRepository.create_location

    async def hooked_create(self, location):
        if location.location_code == "BLD-CH-BARRIER":
            # Parent is locked with FOR UPDATE by import transaction
            barrier_import_locked.set()
            await barrier_deactivate_called.wait()
        return await orig_create(self, location)

    LocationRepository.create_location = hooked_create

    async def run_import():
        return await real_db_client.post(
            "/api/v1/locations/import/commit",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("barrier_child.csv", csv_bytes, "text/csv")},
            data={"validation_token": token},
        )

    async def run_deactivate():
        await barrier_import_locked.wait()
        # Launch deactivation while import holds FOR UPDATE on parent
        task = asyncio.create_task(
            real_db_client.post(
                f"/api/v1/locations/{parent_id}/deactivate",
                headers={"Authorization": f"Bearer {admin['token']}"},
                json={"version": 1},
            )
        )
        await asyncio.sleep(0.05)  # Yield to allow task to hit DB and block on parent row lock
        barrier_deactivate_called.set()
        return await task

    try:
        import_res, deact_res = await asyncio.gather(run_import(), run_deactivate())
    finally:
        LocationRepository.create_location = orig_create

    # Import succeeds (201); concurrent deactivation is serialized and rejected (409)
    assert import_res.status_code == 201
    assert deact_res.status_code == 409
    assert "active child locations" in deact_res.text.lower()

    # DB state: parent is ACTIVE, child is ACTIVE under parent
    async with session_factory() as session:
        parent_status = (
            await session.execute(
                text("SELECT status FROM core.locations WHERE id = :id"),
                {"id": parent_id},
            )
        ).scalar_one()
        assert parent_status == "ACTIVE"

        child_row = (
            await session.execute(
                text(
                    "SELECT status, parent_location_id FROM core.locations "
                    "WHERE location_code = 'BLD-CH-BARRIER'"
                )
            )
        ).one()
        assert child_row[0] == "ACTIVE"
        assert child_row[1] == parent_id

        # Zero active children beneath inactive parent
        illegal_count = (
            await session.execute(
                text(
                    """
                    SELECT count(*) FROM core.locations c
                    JOIN core.locations p ON c.parent_location_id = p.id
                    WHERE c.status = 'ACTIVE' AND p.status = 'INACTIVE'
                    """
                )
            )
        ).scalar_one()
        assert illegal_count == 0


@pytest.mark.asyncio
async def test_concurrent_imports_same_manual_code_simultaneous_preinsert_validation(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows1 = [["PLT-SIMULT-CODE", "Simult Plant 1", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    rows2 = [["PLT-SIMULT-CODE", "Simult Plant 2", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv1 = _build_csv(CANONICAL_HEADERS, rows1)
    csv2 = _build_csv(CANONICAL_HEADERS, rows2)

    v1 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("sc1.csv", csv1, "text/csv")},
    )
    v2 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("sc2.csv", csv2, "text/csv")},
    )
    t1 = v1.json()["validation_token"]
    t2 = v2.json()["validation_token"]
    assert t1 != t2

    from app.modules.locations.services.import_service import LocationImportService

    orig_validate = LocationImportService.validate_import
    b_w1_val = asyncio.Event()
    b_w2_val = asyncio.Event()
    val_call_count = 0

    async def barrier_validate(self, *args, **kwargs):
        nonlocal val_call_count
        val_call_count += 1
        current_call = val_call_count
        res = await orig_validate(self, *args, **kwargs)
        if current_call == 1:
            b_w1_val.set()
            await b_w2_val.wait()
        elif current_call == 2:
            b_w2_val.set()
        return res

    LocationImportService.validate_import = barrier_validate

    try:
        req1 = real_db_client.post(
            "/api/v1/locations/import/commit",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("sc1.csv", csv1, "text/csv")},
            data={"validation_token": t1},
        )
        req2 = real_db_client.post(
            "/api/v1/locations/import/commit",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("sc2.csv", csv2, "text/csv")},
            data={"validation_token": t2},
        )
        resps = await asyncio.gather(req1, req2)
    finally:
        LocationImportService.validate_import = orig_validate

    statuses = sorted([r.status_code for r in resps])
    assert statuses == [201, 409]
    conflict_resp = next(r for r in resps if r.status_code == 409)
    assert (
        "location code collision" in conflict_resp.text.lower()
        or "current database state" in conflict_resp.text.lower()
    )

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE location_code = 'PLT-SIMULT-CODE'"
                )
            )
        ).scalar_one()
        assert cnt == 1


@pytest.mark.asyncio
async def test_concurrent_imports_same_barcode_simultaneous_preinsert_validation(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows1 = [["PLT-BC-S1", "Plant BC S1", "PLANT", "", "ACTIVE", "", "", "", "", "BC-SIMULT-RACE"]]
    rows2 = [["PLT-BC-S2", "Plant BC S2", "PLANT", "", "ACTIVE", "", "", "", "", "BC-SIMULT-RACE"]]
    csv1 = _build_csv(CANONICAL_HEADERS, rows1)
    csv2 = _build_csv(CANONICAL_HEADERS, rows2)

    v1 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("sbc1.csv", csv1, "text/csv")},
    )
    v2 = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("sbc2.csv", csv2, "text/csv")},
    )
    t1 = v1.json()["validation_token"]
    t2 = v2.json()["validation_token"]
    assert t1 != t2

    from app.modules.locations.services.import_service import LocationImportService

    orig_validate = LocationImportService.validate_import
    b_bc1_val = asyncio.Event()
    b_bc2_val = asyncio.Event()
    val_call_count = 0

    async def barrier_validate(self, *args, **kwargs):
        nonlocal val_call_count
        val_call_count += 1
        current_call = val_call_count
        res = await orig_validate(self, *args, **kwargs)
        if current_call == 1:
            b_bc1_val.set()
            await b_bc2_val.wait()
        elif current_call == 2:
            b_bc2_val.set()
        return res

    LocationImportService.validate_import = barrier_validate

    try:
        req1 = real_db_client.post(
            "/api/v1/locations/import/commit",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("sbc1.csv", csv1, "text/csv")},
            data={"validation_token": t1},
        )
        req2 = real_db_client.post(
            "/api/v1/locations/import/commit",
            headers={"Authorization": f"Bearer {admin['token']}"},
            files={"file": ("sbc2.csv", csv2, "text/csv")},
            data={"validation_token": t2},
        )
        resps = await asyncio.gather(req1, req2)
    finally:
        LocationImportService.validate_import = orig_validate

    statuses = sorted([r.status_code for r in resps])
    assert statuses == [201, 409]
    conflict_resp = next(r for r in resps if r.status_code == 409)
    assert (
        "barcode collision" in conflict_resp.text.lower()
        or "current database state" in conflict_resp.text.lower()
    )

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE barcode_value = 'BC-SIMULT-RACE'"
                )
            )
        ).scalar_one()
        assert cnt == 1


@pytest.mark.asyncio
async def test_manager_can_import_hierarchy_with_explicit_codes_in_auto_mode(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager Import", "mgr.import@plant.com", "MANAGER"
    )

    # Ensure code mode is AUTO
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        await session.execute(
            text(
                "UPDATE core.organization_settings SET settings_json = "
                "jsonb_set(COALESCE(settings_json, '{}'::jsonb), "
                "'{location.code_generation_mode}', '\"AUTO\"');"
            )
        )
        await session.commit()

    rows = [
        ["PLT-MGR-AUTO", "Manager Site", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["BLD-MGR-AUTO", "Manager Bld", "BUILDING", "PLT-MGR-AUTO", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    # Validate as MANAGER
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        files={"file": ("mgr.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    v_data = v_res.json()
    assert v_data["can_commit"] is True
    token = v_data["validation_token"]

    # Commit as MANAGER
    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        files={"file": ("mgr.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 201

    # Verify both locations exist in PostgreSQL
    async with session_factory() as session:
        cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.locations "
                    "WHERE location_code IN ('PLT-MGR-AUTO', 'BLD-MGR-AUTO')"
                )
            )
        ).scalar_one()
        assert cnt == 2


@pytest.mark.asyncio
async def test_manager_can_import_with_auto_generated_codes(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager Auto", "mgr.auto@plant.com", "MANAGER"
    )

    rows = [
        ["", "Manager Auto Site", "PLANT", "", "ACTIVE", "", "", "", "", ""]
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)

    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        files={"file": ("auto_mgr.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    token = v_res.json()["validation_token"]

    c_res = await real_db_client.post(
        "/api/v1/locations/import/commit",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        files={"file": ("auto_mgr.csv", csv_bytes, "text/csv")},
        data={"validation_token": token},
    )
    assert c_res.status_code == 201

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        loc_code = (
            await session.execute(
                text("SELECT location_code FROM core.locations WHERE name = 'Manager Auto Site'")
            )
        ).scalar_one()
        assert loc_code.startswith("LOC-")
        assert len(loc_code) == 10


@pytest.mark.asyncio
async def test_missing_explicit_code_for_in_file_parent_rejected(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)

    rows = [
        ["", "Parent No Code", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["BLD-CH-NOCODE", "Child", "BUILDING", "PARENT-NO-CODE", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("missing_code.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    v_data = v_res.json()
    assert v_data["can_commit"] is False
    errors = v_data["errors"]
    assert any(e["error_code"] == "UNKNOWN_PARENT" for e in errors)


@pytest.mark.asyncio
async def test_existing_location_code_modification_forbidden_without_change_code(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager Patch", "mgr.patch@plant.com", "MANAGER"
    )

    admin_user = await _get_admin_user(admin["email"])
    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    loc_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id,
                    status, version, created_by_user_id, updated_by_user_id, created_at, updated_at
                ) VALUES (
                    :id, 'PLT-ORIG-CODE', 'Original Location',
                    (SELECT id FROM core.location_types WHERE code = 'PLANT'),
                    'ACTIVE', 1, :actor_id, :actor_id, now(), now()
                );
                """
            ),
            {"id": loc_id, "actor_id": admin_user.id},
        )
        await session.commit()

    # Manager attempts to modify the existing location code via PATCH
    patch_res = await real_db_client.patch(
        f"/api/v1/locations/{loc_id}",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        json={"location_code": "PLT-MODIFIED-CODE", "version": 1},
    )
    assert patch_res.status_code == 422
    assert "locations.change_code" in patch_res.text.lower()


@pytest.mark.asyncio
async def test_case_insensitive_duplicate_codes_rejected_in_auto_mode(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)

    # 1. In-file duplicate case-insensitive
    rows = [
        ["PLT-CI-DUP", "Plant Upper", "PLANT", "", "ACTIVE", "", "", "", "", ""],
        ["plt-ci-dup", "Plant Lower", "PLANT", "", "ACTIVE", "", "", "", "", ""],
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("ci_dup.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    assert any(e["error_code"] == "DUPLICATE_LOCATION_CODE" for e in v_res.json()["errors"])


@pytest.mark.asyncio
async def test_admin_and_manager_code_permission_parity_in_import(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)
    mgr = await _create_active_user(
        real_db_client, admin["token"], "Manager Parity", "mgr.parity@plant.com", "MANAGER"
    )

    # Both ADMIN and MANAGER can import new locations with explicit codes
    rows_admin = [["PLT-PAR-ADM", "Plant Admin", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_admin = _build_csv(CANONICAL_HEADERS, rows_admin)
    v_adm = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("adm.csv", csv_admin, "text/csv")},
    )
    assert v_adm.status_code == 200 and v_adm.json()["can_commit"] is True

    rows_mgr = [["PLT-PAR-MGR", "Plant Mgr", "PLANT", "", "ACTIVE", "", "", "", "", ""]]
    csv_mgr = _build_csv(CANONICAL_HEADERS, rows_mgr)
    v_mgr = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {mgr['token']}"},
        files={"file": ("mgr.csv", csv_mgr, "text/csv")},
    )
    assert v_mgr.status_code == 200 and v_mgr.json()["can_commit"] is True


@pytest.mark.asyncio
async def test_concurrent_parent_deactivation_first_then_import_commit_with_barriers(
    real_db_client: AsyncClient,
) -> None:
    admin = await _setup_active_admin(real_db_client)
    admin_user = await _get_admin_user(admin["email"])

    settings = make_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    parent_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id,
                    status, version, created_by_user_id, updated_by_user_id, created_at, updated_at
                ) VALUES (
                    :id, 'PLT-REV-PAR', 'Reverse Race Parent',
                    (SELECT id FROM core.location_types WHERE code = 'PLANT'),
                    'ACTIVE', 1, :actor_id, :actor_id, now(), now()
                );
                """
            ),
            {"id": parent_id, "actor_id": admin_user.id},
        )
        await session.commit()

    rows = [
        [
            "BLD-REV-CH", "Child Reverse Race", "BUILDING",
            "PLT-REV-PAR", "ACTIVE", "", "", "", "", "",
        ]
    ]
    csv_bytes = _build_csv(CANONICAL_HEADERS, rows)
    v_res = await real_db_client.post(
        "/api/v1/locations/import/validate",
        headers={"Authorization": f"Bearer {admin['token']}"},
        files={"file": ("rev_child.csv", csv_bytes, "text/csv")},
    )
    assert v_res.status_code == 200
    token = v_res.json()["validation_token"]

    barrier_deact_locked = asyncio.Event()
    barrier_import_waiting = asyncio.Event()

    from app.modules.locations.repositories.location_repository import LocationRepository

    orig_get_update = LocationRepository.get_by_id_for_update

    async def hooked_get_update(self, location_id, *args, **kwargs):
        loc = await orig_get_update(self, location_id, *args, **kwargs)
        if loc and loc.location_code == "PLT-REV-PAR":
            # Deactivation holds row lock on parent!
            barrier_deact_locked.set()
            await barrier_import_waiting.wait()
        return loc

    LocationRepository.get_by_id_for_update = hooked_get_update

    async def run_deactivate():
        # Deactivation runs and locks parent row first
        return await real_db_client.post(
            f"/api/v1/locations/{parent_id}/deactivate",
            headers={"Authorization": f"Bearer {admin['token']}"},
            json={"version": 1},
        )

    async def run_import():
        await barrier_deact_locked.wait()
        # Launch import while deactivation holds parent lock
        task = asyncio.create_task(
            real_db_client.post(
                "/api/v1/locations/import/commit",
                headers={"Authorization": f"Bearer {admin['token']}"},
                files={"file": ("rev_child.csv", csv_bytes, "text/csv")},
                data={"validation_token": token},
            )
        )
        await asyncio.sleep(0.05)  # Yield to allow import query to block in DB on parent row lock
        barrier_import_waiting.set()
        return await task

    try:
        deact_res, import_res = await asyncio.gather(run_deactivate(), run_import())
    finally:
        LocationRepository.get_by_id_for_update = orig_get_update

    # Deactivation succeeds (200); import is unblocked after commit,
    # detects INACTIVE, and rejects with 409 Conflict.
    assert deact_res.status_code == 200
    assert import_res.status_code == 409
    assert (
        "inactive" in import_res.text.lower()
        or "current database state" in import_res.text.lower()
    )

    # Invariants in DB: parent is INACTIVE; child does not exist
    async with session_factory() as session:
        parent_status = (
            await session.execute(
                text("SELECT status FROM core.locations WHERE id = :id"),
                {"id": parent_id},
            )
        ).scalar_one()
        assert parent_status == "INACTIVE"

        child_cnt = (
            await session.execute(
                text("SELECT count(*) FROM core.locations WHERE location_code = 'BLD-REV-CH'")
            )
        ).scalar_one()
        assert child_cnt == 0

        # Zero active children beneath inactive parent
        illegal_cnt = (
            await session.execute(
                text(
                    """
                    SELECT count(*) FROM core.locations c
                    JOIN core.locations p ON c.parent_location_id = p.id
                    WHERE c.status = 'ACTIVE' AND p.status = 'INACTIVE'
                    """
                )
            )
        ).scalar_one()
        assert illegal_cnt == 0
