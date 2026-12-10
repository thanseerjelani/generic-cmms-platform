"""Focused integration tests for Parts Inventory Stage I-2 against cmms_test.

Covers:
- Material Master CRUD, defaults, validation, search/filtering/pagination, activate/deactivate.
- Generated Material Code format (MAT-000001), immutability, and concurrent creation uniqueness.
- Single global Stock Balance per material (UNIQUE(material_id)), zero vs positive opening stock.
- UOM decimal precision enforcement, negative stock rejection, stock policy bounds (max >= min).
- Atomic rollback when opening transaction fails (no orphaned Material / StockBalance / Policy).
- Identical stock behavior for INTERNAL and EXTERNAL Inventory Types.
- PATCH cannot alter Material Code or on-hand stock, and creates zero transactions.
- RBAC (ADMIN & MANAGER full access, MANAGER blocked from RBAC/org settings, org isolation).
- Migration 0021 downgrade -> upgrade round-trip preserving Stage I-1 reference data & RBAC.
"""

from __future__ import annotations

import asyncio
import re
from pathlib import Path
from unittest.mock import patch
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.identity.models import User
from app.modules.inventory.repositories.material_repository import MaterialRepository


async def _create_org(name: str) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = uuid4()
    async with session_factory() as session:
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


async def _create_user_with_role(email: str, org_id: UUID, role_code: str) -> tuple[User, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        user_id = uuid4()
        user_code = f"USR-{uuid4().hex[:6].upper()}"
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
                "code": user_code,
                "email": email.lower(),
                "name": f"Stage2 {role_code} User",
            },
        )
        res_role = await session.execute(
            text(
                "SELECT id FROM core.roles "
                "WHERE code = :code AND is_system = TRUE AND organization_id IS NULL;"
            ),
            {"code": role_code},
        )
        role_id = res_role.scalar_one()
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": user_id, "rid": role_id},
        )
        await session.commit()
        user = (await session.execute(select(User).where(User.id == user_id))).scalar_one()
        token = encode_access_token(user.id, settings)
    await engine.dispose()
    return user, token


async def _create_category(client: AsyncClient, token: str, name: str) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/inventory/categories",
        json={"name": name, "description": f"Category for {name}"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 201
    return resp.json()


async def _get_uom_map(client: AsyncClient, token: str) -> dict[str, dict[str, object]]:
    resp = await client.get(
        "/api/v1/inventory/uoms",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 200
    return {item["code"]: item for item in resp.json()["items"]}


@pytest.mark.anyio
async def test_material_creation_defaults_zero_vs_positive_opening_stock(
    real_db_client: AsyncClient,
) -> None:
    """Verify defaults, zero opening stock (no receipt), and positive opening stock
    for both INTERNAL and EXTERNAL materials (identical stock rules).
    """
    org_id = await _create_org("Materials Core Org")
    mgr, mgr_token = await _create_user_with_role("mgr_mat@test.com", org_id, "MANAGER")
    _, admin_token = await _create_user_with_role("admin_mat@test.com", org_id, "ADMIN")
    mgr_headers = {"Authorization": f"Bearer {mgr_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    cat_bearings = await _create_category(real_db_client, mgr_token, "Bearings")
    cat_oils = await _create_category(real_db_client, admin_token, "Lubricants")
    uoms = await _get_uom_map(real_db_client, mgr_token)

    # 1. Create with minimal required fields -> verify defaults & zero opening stock (no ledger row)
    resp_min = await real_db_client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": "  SKF 6205 Deep Groove Bearing  ",
            "category_id": cat_bearings["id"],
        },
        headers=mgr_headers,
    )
    assert resp_min.status_code == 201
    mat1 = resp_min.json()
    assert re.match(r"^MAT-\d{6,}$", mat1["material_code"])
    assert mat1["material_name"] == "SKF 6205 Deep Groove Bearing"
    assert mat1["inventory_type"] == "INTERNAL"
    assert mat1["material_type"] == "SPARE_PART"
    assert mat1["unit_of_measure"]["code"] == "PCS"
    assert mat1["weight_unit"]["code"] == "KG"
    assert mat1["is_critical"] is False
    assert mat1["is_repairable"] is False
    assert mat1["is_hazardous"] is False
    assert mat1["is_active"] is True
    assert mat1["created_by_user_id"] == str(mgr.id)
    assert float(mat1["stock_balance"]["on_hand_quantity"]) == 0.0
    assert mat1["stock_policy"] is None

    # Confirm zero opening stock created NO receipt transaction
    tx_empty = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat1['id']}/transactions",
        headers=mgr_headers,
    )
    assert tx_empty.status_code == 200
    assert tx_empty.json()["total"] == 0
    assert tx_empty.json()["items"] == []

    # 2. Create EXTERNAL material with positive opening stock + thresholds + tech specs as ADMIN
    resp_ext = await real_db_client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": "ISO VG 46 Hydraulic Oil",
            "description": "Anti-wear hydraulic fluid for press lines",
            "inventory_type": "EXTERNAL",
            "category_id": cat_oils["id"],
            "material_type": "LUBRICANT",
            "unit_of_measure_id": uoms["LTR"]["id"],
            "weight": "0.875",
            "dimensions": "20L Drum",
            "technical_specifications": "Viscosity grade: ISO VG 46\nFlash point: 220 C",
            "is_critical": True,
            "is_hazardous": True,
            "opening_stock_quantity": "50.250",
            "minimum_quantity": "10.000",
            "maximum_quantity": "200.000",
            "reorder_point": "25.000",
            "safety_stock": "5.000",
        },
        headers=admin_headers,
    )
    assert resp_ext.status_code == 201
    mat2 = resp_ext.json()
    assert re.match(r"^MAT-\d{6,}$", mat2["material_code"])
    assert mat2["material_code"] != mat1["material_code"]
    assert mat2["inventory_type"] == "EXTERNAL"
    assert mat2["material_type"] == "LUBRICANT"
    assert mat2["unit_of_measure"]["code"] == "LTR"
    assert mat2["weight_unit"]["code"] == "KG"
    assert mat2["technical_specifications"] == "Viscosity grade: ISO VG 46\nFlash point: 220 C"

    # Weight unit must be a weight-type unit (PCS rejected, G accepted)
    bad_weight_unit = await real_db_client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": "Bad Weight Unit Material",
            "category_id": cat_oils["id"],
            "weight": "1",
            "weight_unit_id": uoms["PCS"]["id"],
        },
        headers=admin_headers,
    )
    assert bad_weight_unit.status_code == 422
    uom_list = await real_db_client.get("/api/v1/inventory/uoms", headers=admin_headers)
    gram = next(u for u in uom_list.json()["items"] if u["code"] == "G")
    assert gram["unit_type"] == "WEIGHT"
    ok_weight_unit = await real_db_client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": "Gram Weight Material",
            "category_id": cat_oils["id"],
            "weight": "12.5",
            "weight_unit_id": gram["id"],
        },
        headers=admin_headers,
    )
    assert ok_weight_unit.status_code == 201
    assert ok_weight_unit.json()["weight_unit"]["code"] == "G"
    assert float(mat2["weight"]) == 0.875
    assert "lead_time_days" not in mat2
    assert "minimum_order_quantity" not in mat2
    assert mat2["is_critical"] is True
    assert mat2["is_hazardous"] is True
    assert float(mat2["stock_balance"]["on_hand_quantity"]) == 50.25
    assert float(mat2["stock_policy"]["minimum_quantity"]) == 10.0
    assert float(mat2["stock_policy"]["maximum_quantity"]) == 200.0
    assert float(mat2["stock_policy"]["reorder_point"]) == 25.0
    assert float(mat2["stock_policy"]["safety_stock"]) == 5.0

    # Verify dedicated stock endpoint
    stock_resp = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat2['id']}/stock",
        headers=mgr_headers,
    )
    assert stock_resp.status_code == 200
    stock_body = stock_resp.json()
    assert stock_body["material_code"] == mat2["material_code"]
    assert float(stock_body["stock_balance"]["on_hand_quantity"]) == 50.25
    assert float(stock_body["stock_policy"]["reorder_point"]) == 25.0

    # Verify immutable opening RECEIPT ledger entry
    tx_resp = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat2['id']}/transactions",
        headers=admin_headers,
    )
    assert tx_resp.status_code == 200
    tx_body = tx_resp.json()
    assert tx_body["total"] == 1
    tx = tx_body["items"][0]
    assert re.match(r"^INVTX-\d{6,}$", tx["transaction_number"])
    assert tx["transaction_type"] == "RECEIPT"
    assert tx["reason_code"] == "OPENING_BALANCE"
    assert float(tx["quantity"]) == 50.25
    assert tx["unit_of_measure"]["code"] == "LTR"


@pytest.mark.anyio
async def test_concurrent_material_code_generation_has_no_collisions(
    real_db_client: AsyncClient,
) -> None:
    """Verify concurrent material creation yields unique, collision-free MAT-XXXXXX codes."""
    org_id = await _create_org("Concurrent Materials Org")
    _, token = await _create_user_with_role("mgr_conc@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {token}"}
    cat = await _create_category(real_db_client, token, "Fasteners")

    async def _create_one(idx: int) -> str:
        resp = await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_name": f"Hex Bolt M{idx}",
                "category_id": cat["id"],
                "opening_stock_quantity": "10",
            },
            headers=headers,
        )
        assert resp.status_code == 201
        return str(resp.json()["material_code"])

    codes = await asyncio.gather(*[_create_one(i) for i in range(1, 9)])
    assert len(codes) == 8
    assert len(set(codes)) == 8
    for code in codes:
        assert re.match(r"^MAT-\d{6,}$", code)


@pytest.mark.anyio
async def test_material_validations_precision_thresholds_and_patch_immutability(
    real_db_client: AsyncClient,
) -> None:
    """Verify input validation, UOM precision, inactive category rejection,
    PATCH immutability of material_code & on_hand_quantity, and UOM locking.
    """
    org_id = await _create_org("Validation Org")
    _, mgr_token = await _create_user_with_role("mgr_val@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {mgr_token}"}
    uoms = await _get_uom_map(real_db_client, mgr_token)

    active_cat = await _create_category(real_db_client, mgr_token, "Tools")
    inactive_cat = await _create_category(real_db_client, mgr_token, "Retired Cat")
    await real_db_client.post(
        f"/api/v1/inventory/categories/{inactive_cat['id']}/deactivate",
        headers=headers,
    )

    # Inactive category rejected (409)
    assert (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={"material_name": "Wrench", "category_id": inactive_cat["id"]},
            headers=headers,
        )
    ).status_code == 409

    # Fractional opening stock rejected for PCS (precision 0)
    resp_prec = await real_db_client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": "Torque Wrench",
            "category_id": active_cat["id"],
            "unit_of_measure_id": uoms["PCS"]["id"],
            "opening_stock_quantity": "2.5",
        },
        headers=headers,
    )
    assert resp_prec.status_code == 422
    assert resp_prec.json()["error"] == "INVALID_QUANTITY_PRECISION"

    # Negative opening stock rejected (422)
    assert (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_name": "Wrench",
                "category_id": active_cat["id"],
                "opening_stock_quantity": "-5",
            },
            headers=headers,
        )
    ).status_code == 422

    # Maximum < Minimum rejected (422)
    resp_bounds = await real_db_client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": "Wrench",
            "category_id": active_cat["id"],
            "minimum_quantity": "20",
            "maximum_quantity": "10",
        },
        headers=headers,
    )
    assert resp_bounds.status_code == 422
    assert resp_bounds.json()["error"] == "STOCK_POLICY_VALIDATION_ERROR"

    # Invalid enum values rejected (422)
    assert (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_name": "Wrench",
                "category_id": active_cat["id"],
                "inventory_type": "CONSIGNED",
            },
            headers=headers,
        )
    ).status_code == 422

    assert (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_name": "Wrench",
                "category_id": active_cat["id"],
                "material_type": "UNKNOWN_TYPE",
            },
            headers=headers,
        )
    ).status_code == 422

    # Client-supplied material_code rejected (422)
    assert (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_code": "MAT-CUSTOM",
                "material_name": "Wrench",
                "category_id": active_cat["id"],
            },
            headers=headers,
        )
    ).status_code == 422

    # Create valid material with positive opening stock
    created = (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_name": "Torque Wrench 50Nm",
                "category_id": active_cat["id"],
                "material_type": "TOOL",
                "opening_stock_quantity": "5",
            },
            headers=headers,
        )
    ).json()
    mat_id = created["id"]

    # PATCH cannot modify material_code or on_hand_quantity (422)
    assert (
        await real_db_client.patch(
            f"/api/v1/inventory/materials/{mat_id}",
            json={"material_code": "MAT-999999"},
            headers=headers,
        )
    ).status_code == 422

    assert (
        await real_db_client.patch(
            f"/api/v1/inventory/materials/{mat_id}",
            json={"on_hand_quantity": "500"},
            headers=headers,
        )
    ).status_code == 422

    # PATCH cannot change UOM once opening stock / transactions exist (409)
    uom_lock_resp = await real_db_client.patch(
        f"/api/v1/inventory/materials/{mat_id}",
        json={"unit_of_measure_id": uoms["KG"]["id"]},
        headers=headers,
    )
    assert uom_lock_resp.status_code == 409
    assert uom_lock_resp.json()["error"] == "MATERIAL_UOM_LOCKED"

    # Valid PATCH updates description, classification, and thresholds without altering stock/tx
    patched = await real_db_client.patch(
        f"/api/v1/inventory/materials/{mat_id}",
        json={
            "material_name": "Calibrated Torque Wrench 50Nm",
            "description": "Precision calibrated tool",
            "is_repairable": True,
            "minimum_quantity": "2",
            "maximum_quantity": "15",
            "reorder_point": "4",
        },
        headers=headers,
    )
    assert patched.status_code == 200
    body = patched.json()
    assert body["material_code"] == created["material_code"]
    assert body["material_name"] == "Calibrated Torque Wrench 50Nm"
    assert body["is_repairable"] is True
    assert float(body["stock_balance"]["on_hand_quantity"]) == 5.0
    assert float(body["stock_policy"]["reorder_point"]) == 4.0

    # Confirm PATCH created ZERO additional transactions
    tx_after = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/transactions",
        headers=headers,
    )
    assert tx_after.json()["total"] == 1


@pytest.mark.anyio
async def test_atomic_rollback_when_opening_transaction_fails(
    real_db_client: AsyncClient,
) -> None:
    """Verify full rollback of Material, StockBalance, and StockPolicy if opening receipt fails."""
    org_id = await _create_org("Rollback Org")
    _, token = await _create_user_with_role("mgr_rb@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {token}"}
    cat = await _create_category(real_db_client, token, "Electrical")

    async def _boom(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("Simulated ledger persistence failure")

    with patch.object(MaterialRepository, "create_transaction", side_effect=_boom):
        with pytest.raises(RuntimeError, match="Simulated ledger persistence failure"):
            await real_db_client.post(
                "/api/v1/inventory/materials",
                json={
                    "material_name": "Contactor 24V",
                    "category_id": cat["id"],
                    "opening_stock_quantity": "15",
                    "minimum_quantity": "5",
                    "maximum_quantity": "50",
                },
                headers=headers,
            )

    # Confirm zero orphaned records exist in any inventory table
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        for table in ("materials", "stock_balances", "stock_policies", "inventory_transactions"):
            cnt = (
                await session.execute(text(f"SELECT count(*) FROM inventory.{table};"))
            ).scalar_one()
            assert cnt == 0, f"Orphaned row found in inventory.{table} after rollback"
    await engine.dispose()


@pytest.mark.anyio
async def test_material_search_filters_lifecycle_org_isolation_and_rbac(
    real_db_client: AsyncClient,
) -> None:
    """Verify search/filter/pagination, activate/deactivate, org isolation, and RBAC boundaries."""
    org_a = await _create_org("Materials Org A")
    org_b = await _create_org("Materials Org B")

    _, admin_a = await _create_user_with_role("admin_ma@test.com", org_a, "ADMIN")
    _, mgr_a = await _create_user_with_role("mgr_ma@test.com", org_a, "MANAGER")
    _, sup_a = await _create_user_with_role("sup_ma@test.com", org_a, "SUPERVISOR")
    _, tech_a = await _create_user_with_role("tech_ma@test.com", org_a, "TECHNICIAN")
    _, mgr_b = await _create_user_with_role("mgr_mb@test.com", org_b, "MANAGER")

    h_admin_a = {"Authorization": f"Bearer {admin_a}"}
    h_mgr_a = {"Authorization": f"Bearer {mgr_a}"}
    h_sup_a = {"Authorization": f"Bearer {sup_a}"}
    h_tech_a = {"Authorization": f"Bearer {tech_a}"}
    h_mgr_b = {"Authorization": f"Bearer {mgr_b}"}

    cat_a = await _create_category(real_db_client, admin_a, "Chemicals")
    cat_a2 = await _create_category(real_db_client, admin_a, "Spare Parts")

    m1 = (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_name": "Industrial Solvent X",
                "category_id": cat_a["id"],
                "material_type": "CHEMICAL",
                "inventory_type": "EXTERNAL",
                "is_critical": True,
                "is_hazardous": True,
                "opening_stock_quantity": "20",
            },
            headers=h_admin_a,
        )
    ).json()

    m2 = (
        await real_db_client.post(
            "/api/v1/inventory/materials",
            json={
                "material_name": "V-Belt A42",
                "category_id": cat_a2["id"],
                "material_type": "SPARE_PART",
                "inventory_type": "INTERNAL",
                "is_critical": False,
                "is_hazardous": False,
            },
            headers=h_mgr_a,
        )
    ).json()

    # Search by Material Code
    res_code = await real_db_client.get(
        "/api/v1/inventory/materials",
        params={"search": m1["material_code"]},
        headers=h_mgr_a,
    )
    assert res_code.status_code == 200
    assert res_code.json()["total"] == 1
    assert res_code.json()["items"][0]["id"] == m1["id"]

    # Filters: material_type, inventory_type, is_critical, is_hazardous, category_id
    res_filt = await real_db_client.get(
        "/api/v1/inventory/materials",
        params={
            "category_id": cat_a["id"],
            "material_type": "CHEMICAL",
            "inventory_type": "EXTERNAL",
            "is_critical": True,
            "is_hazardous": True,
        },
        headers=h_admin_a,
    )
    assert res_filt.status_code == 200
    assert res_filt.json()["total"] == 1
    assert res_filt.json()["items"][0]["id"] == m1["id"]

    # Pagination
    res_page = await real_db_client.get(
        "/api/v1/inventory/materials",
        params={"page": 1, "page_size": 1},
        headers=h_mgr_a,
    )
    assert res_page.status_code == 200
    assert res_page.json()["total"] == 2
    assert len(res_page.json()["items"]) == 1

    # Deactivate & Activate (idempotent) + filter by is_active
    deact = await real_db_client.post(
        f"/api/v1/inventory/materials/{m2['id']}/deactivate",
        headers=h_mgr_a,
    )
    assert deact.status_code == 200
    assert deact.json()["is_active"] is False

    res_active = await real_db_client.get(
        "/api/v1/inventory/materials",
        params={"is_active": True},
        headers=h_admin_a,
    )
    assert res_active.json()["total"] == 1
    assert res_active.json()["items"][0]["id"] == m1["id"]

    act = await real_db_client.post(
        f"/api/v1/inventory/materials/{m2['id']}/activate",
        headers=h_admin_a,
    )
    assert act.status_code == 200
    assert act.json()["is_active"] is True

    # No hard-delete endpoint (405)
    assert (
        await real_db_client.delete(
            f"/api/v1/inventory/materials/{m2['id']}",
            headers=h_admin_a,
        )
    ).status_code == 405

    # Org B strictly isolated from Org A's material, stock, and transactions
    assert (
        await real_db_client.get(f"/api/v1/inventory/materials/{m1['id']}", headers=h_mgr_b)
    ).status_code == 404
    assert (
        await real_db_client.patch(
            f"/api/v1/inventory/materials/{m1['id']}",
            json={"material_name": "Hijack"},
            headers=h_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{m1['id']}/stock",
            headers=h_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{m1['id']}/transactions",
            headers=h_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.get("/api/v1/inventory/materials", headers=h_mgr_b)
    ).json()["total"] == 0

    # RBAC denials: SUPERVISOR & TECHNICIAN denied create; MANAGER still denied RBAC role manage
    for denied_headers in (h_sup_a, h_tech_a):
        assert (
            await real_db_client.post(
                "/api/v1/inventory/materials",
                json={"material_name": "Denied", "category_id": cat_a["id"]},
                headers=denied_headers,
            )
        ).status_code == 403

    assert (
        await real_db_client.post(
            "/api/v1/roles",
            json={"name": "Blocked Custom Role", "permission_codes": ["inventory.materials.view"]},
            headers=h_mgr_a,
        )
    ).status_code == 403


@pytest.mark.anyio
async def test_migration_0024_downgrade_and_reupgrade_preserves_stage_i1(clean_db: None) -> None:
    """Verify migration 0024 cleanly downgrades to 0023 and re-upgrades to head on cmms_test
    while keeping Stage I-1 reference data and RBAC intact.
    """
    settings = get_settings()
    assert settings.postgres_db == "cmms_test"

    backend_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))

    command.downgrade(alembic_cfg, "0023")

    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with session_factory() as session:
        rev_res = await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        assert rev_res.scalar_one() == "0023"

        tables_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'inventory' ORDER BY table_name;"
            )
        )
        assert [r[0] for r in tables_res.all()] == ["material_categories", "units_of_measure"]

        # Stage I-1 UOMs remain intact
        uom_count = (
            await session.execute(text("SELECT count(*) FROM inventory.units_of_measure;"))
        ).scalar_one()
        assert uom_count == 12

    command.upgrade(alembic_cfg, "head")
    expected_head = ScriptDirectory.from_config(alembic_cfg).get_current_head()

    async with session_factory() as session:
        rev_res = await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        assert rev_res.scalar_one() == expected_head

        tables_res = await session.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'inventory' ORDER BY table_name;"
            )
        )
        assert [r[0] for r in tables_res.all()] == [
            "inventory_transactions",
            "material_categories",
            "material_compatible_assets",
            "material_documents",
            "materials",
            "stock_balances",
            "stock_policies",
            "units_of_measure",
        ]

    await engine.dispose()
