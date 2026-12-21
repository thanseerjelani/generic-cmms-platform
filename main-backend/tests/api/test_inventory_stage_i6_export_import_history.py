"""Focused backend integration tests for Stage I-6 CSV export, bulk import, and history."""

from __future__ import annotations

import csv
import io
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token


async def _create_org(name: str) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = uuid4()
    async with sf() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, :name, 'Manufacturing', 'IN');"
            ),
            {"id": org_id, "name": name},
        )
        await session.commit()
    await engine.dispose()
    return org_id


async def _create_user_with_role(email: str, org_id: UUID, role_code: str) -> tuple[UUID, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    user_id = uuid4()
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, user_code, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :email, :email, :name, 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {
                "id": user_id,
                "org_id": org_id,
                "code": f"USR-{uuid4().hex[:6].upper()}",
                "email": email.lower(),
                "name": f"Stage I6 {role_code}",
            },
        )
        role_id = (
            await session.execute(
                text(
                    "SELECT id FROM core.roles "
                    "WHERE code = :code AND is_system = TRUE AND organization_id IS NULL;"
                ),
                {"code": role_code},
            )
        ).scalar_one()
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": user_id, "rid": role_id},
        )
        await session.commit()
    await engine.dispose()
    return user_id, encode_access_token(user_id, settings)


@pytest.mark.asyncio
async def test_bulk_csv_template_validate_all_or_nothing_commit_and_export(
    real_db_client: AsyncClient,
) -> None:
    """Verify template, dry-run validation, forbidden columns, all-or-nothing commit, and export."""
    org_id = await _create_org("Stage I6 Import Export Org")
    _, admin_token = await _create_user_with_role("admin_i6@test.com", org_id, "ADMIN")
    headers = {"Authorization": f"Bearer {admin_token}"}

    cat_res = await real_db_client.post(
        "/api/v1/inventory/categories",
        json={"name": "Bearings"},
        headers=headers,
    )
    assert cat_res.status_code == 201
    cat_id = cat_res.json()["id"]

    # 1. Template download excludes cost, SAP, ABC, material_code, site, WO
    tpl = await real_db_client.get(
        "/api/v1/inventory/materials/import/template",
        headers=headers,
    )
    assert tpl.status_code == 200
    tpl_headers = next(csv.reader(io.StringIO(tpl.text)))
    assert "material_name" in tpl_headers
    assert "category_name" in tpl_headers
    for forbidden in (
        "material_code",
        "unit_cost",
        "sap_material_group",
        "abc_class",
        "site_id",
        "lead_time_days",
        "minimum_order_quantity",
    ):
        assert forbidden not in tpl_headers

    # 2. Forbidden column rejected during validation
    bad_col_csv = "material_code,material_name,category_name\nMAT-999,Bearing,Bearings\n"
    val_bad_col = await real_db_client.post(
        "/api/v1/inventory/materials/import/validate",
        files={"file": ("bad.csv", bad_col_csv.encode("utf-8"), "text/csv")},
        headers=headers,
    )
    assert val_bad_col.status_code == 200
    assert val_bad_col.json()["can_commit"] is False
    assert len(val_bad_col.json()["file_errors"]) >= 1

    # 3. Partial invalid file: dry-run reports 1 valid + 1 invalid; commit rejects all-or-nothing
    mixed_csv = (
        "material_name,category_name,unit_code,opening_stock_quantity,minimum_quantity,"
        "maximum_quantity\n"
        "Bearing 6205,Bearings,PCS,15,5,20\n"
        "Bad Row,MissingCategory,PCS,2.5,10,5\n"
    )
    val_mixed = await real_db_client.post(
        "/api/v1/inventory/materials/import/validate",
        files={"file": ("mixed.csv", mixed_csv.encode("utf-8"), "text/csv")},
        headers=headers,
    )
    assert val_mixed.status_code == 200
    vm = val_mixed.json()
    assert vm["total_rows"] == 2
    assert vm["valid_rows"] == 1
    assert vm["invalid_rows"] == 1
    assert vm["can_commit"] is False

    commit_mixed = await real_db_client.post(
        "/api/v1/inventory/materials/import/commit",
        files={"file": ("mixed.csv", mixed_csv.encode("utf-8"), "text/csv")},
        headers=headers,
    )
    assert commit_mixed.status_code == 422
    # Confirm 0 materials persisted
    assert (
        await real_db_client.get("/api/v1/inventory/materials", headers=headers)
    ).json()["total"] == 0

    # 4. Valid 2-row CSV validates and commits atomically with generated codes & opening ledger
    valid_csv = (
        "material_name,category_name,material_type,inventory_type,unit_code,"
        "opening_stock_quantity,minimum_quantity,maximum_quantity,reorder_point,is_critical\n"
        "Bearing 6205,Bearings,SPARE_PART,INTERNAL,PCS,15,5,30,10,true\n"
        "Grease EP2,Bearings,LUBRICANT,EXTERNAL,KG,2.500,5.000,20.000,8.000,false\n"
    )
    val_ok = await real_db_client.post(
        "/api/v1/inventory/materials/import/validate",
        files={"file": ("valid.csv", valid_csv.encode("utf-8"), "text/csv")},
        headers=headers,
    )
    assert val_ok.status_code == 200
    assert val_ok.json()["can_commit"] is True

    commit_ok = await real_db_client.post(
        "/api/v1/inventory/materials/import/commit",
        files={"file": ("valid.csv", valid_csv.encode("utf-8"), "text/csv")},
        headers=headers,
    )
    assert commit_ok.status_code == 201, commit_ok.text
    c_body = commit_ok.json()
    assert c_body["imported_count"] == 2
    assert all(m["material_code"].startswith("MAT-") for m in c_body["created_materials"])

    # 5. Export respects filters (stock_status=BELOW_MINIMUM returns only Grease EP2)
    exp = await real_db_client.get(
        "/api/v1/inventory/materials/export",
        params={"category_id": cat_id, "stock_status": "BELOW_MINIMUM"},
        headers=headers,
    )
    assert exp.status_code == 200
    rows = list(csv.DictReader(io.StringIO(exp.text)))
    assert len(rows) == 1
    assert rows[0]["material_name"] == "Grease EP2"
    assert rows[0]["stock_status"] == "BELOW_MINIMUM"
    for forbidden in (
        "unit_cost",
        "sap_material_group",
        "abc_class",
        "site_id",
        "work_order_id",
        "lead_time_days",
        "minimum_order_quantity",
    ):
        assert forbidden not in rows[0]

    # 6. History & available files endpoints work cleanly
    mat_id = c_body["created_materials"][0]["id"]
    hist = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/history",
        headers=headers,
    )
    assert hist.status_code == 200
    assert "items" in hist.json()

    avail = await real_db_client.get(
        "/api/v1/inventory/documents/available",
        headers=headers,
    )
    assert avail.status_code == 200
    assert isinstance(avail.json(), list)


def _xlsx_bytes(rows: list[list[object]]) -> bytes:
    import openpyxl

    workbook = openpyxl.Workbook()
    sheet = workbook.active
    for row in rows:
        sheet.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@pytest.mark.asyncio
async def test_bulk_import_accepts_xlsx_and_matches_or_creates_categories(
    real_db_client: AsyncClient,
) -> None:
    """Excel uploads reuse categories case-insensitively and create missing names."""
    org_id = await _create_org("Stage I6 Excel Import Org")
    _, admin_token = await _create_user_with_role("admin_i6_xlsx@test.com", org_id, "ADMIN")
    headers = {"Authorization": f"Bearer {admin_token}"}

    cat_res = await real_db_client.post(
        "/api/v1/inventory/categories",
        json={"name": "TOOLS"},
        headers=headers,
    )
    assert cat_res.status_code == 201
    tools_id = cat_res.json()["id"]

    xlsx_body = _xlsx_bytes(
        [
            ["material_name", "category_name", "unit_code", "opening_stock_quantity"],
            ["Soft Face Mallet", "tools", "PCS", 4],
            ["Inspection Lamp", "Safety Gear", "PCS", 2],
        ]
    )
    validate = await real_db_client.post(
        "/api/v1/inventory/materials/import/validate",
        files={
            "file": (
                "materials.xlsx",
                xlsx_body,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
        headers=headers,
    )
    assert validate.status_code == 200, validate.text
    assert validate.json()["can_commit"] is True
    assert validate.json()["valid_rows"] == 2

    commit = await real_db_client.post(
        "/api/v1/inventory/materials/import/commit",
        files={
            "file": (
                "materials.xlsx",
                xlsx_body,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
        headers=headers,
    )
    assert commit.status_code == 201, commit.text
    assert commit.json()["imported_count"] == 2

    listed = await real_db_client.get(
        "/api/v1/inventory/materials",
        params={"page_size": 50},
        headers=headers,
    )
    assert listed.status_code == 200
    by_name = {item["material_name"]: item for item in listed.json()["items"]}
    assert by_name["Soft Face Mallet"]["category"]["id"] == tools_id
    assert by_name["Soft Face Mallet"]["category"]["name"] == "TOOLS"
    assert by_name["Inspection Lamp"]["category"]["name"] == "Safety Gear"

    cats = await real_db_client.get("/api/v1/inventory/categories", headers=headers)
    assert cats.status_code == 200
    cat_names = {item["name"] for item in cats.json()["items"]}
    assert "TOOLS" in cat_names
    assert "Safety Gear" in cat_names
    assert "tools" not in cat_names
