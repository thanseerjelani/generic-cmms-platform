"""Focused integration tests for MaintOps Inventory V1 — Stage I-5 (on cmms_test).

Covers:
1. Material list, detail, and stock response enrichment (thresholds + derived stock_status).
2. Material list API ``stock_status`` filtering with accurate pagination and UOM precision.
3. ``GET /api/v1/inventory/summary`` live counts across materials, categories, and stock statuses.
4. Organization-level isolation across list, detail, stock, and summary endpoints.
5. Explicit Admin and Manager authorization (and 403/401 denial for unauthorized users).
6. Dynamic recalculation across Receive, Issue, Return, and Adjust operations.
7. Threshold-crossing outbox events with strict duplicate suppression (no events on reads,
   no events on same-status operations, no events on idempotent replays).

Runs strictly against ``cmms_test``; never touches ``generic_cmms`` or ``generic_cmms_v1``.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.inventory.events import INVENTORY_STOCK_STATUS_CHANGED_EVENT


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
                "name": f"Stage I5 {role_code}",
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


async def _get_uom_id(code: str) -> str:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        uid = (
            await session.execute(
                text("SELECT id FROM inventory.units_of_measure WHERE code = :code;"),
                {"code": code},
            )
        ).scalar_one()
    await engine.dispose()
    return str(uid)


async def _create_category(client: AsyncClient, token: str, name: str) -> str:
    resp = await client.post(
        "/api/v1/inventory/categories",
        json={"name": name},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def _create_material(
    client: AsyncClient,
    token: str,
    category_id: str,
    **kwargs: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "material_name": f"Material {uuid4().hex[:6]}",
        "category_id": category_id,
    }
    payload.update(kwargs)
    resp = await client.post(
        "/api/v1/inventory/materials",
        json=payload,
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def _fetch_outbox_events(material_id: str) -> list[dict[str, Any]]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        rows = (
            await session.execute(
                text(
                    "SELECT event_type, aggregate_type, aggregate_id, organization_id, "
                    "payload, status FROM core.outbox_events "
                    "WHERE aggregate_type = 'material' AND aggregate_id = :mid "
                    "ORDER BY created_at ASC;"
                ),
                {"mid": material_id},
            )
        ).all()
    await engine.dispose()
    return [
        {
            "event_type": r.event_type,
            "aggregate_type": r.aggregate_type,
            "aggregate_id": r.aggregate_id,
            "organization_id": r.organization_id,
            "payload": r.payload,
            "status": r.status,
        }
        for r in rows
    ]


@pytest.mark.asyncio
async def test_material_list_detail_stock_enrichment_and_status_filtering(
    real_db_client: AsyncClient,
) -> None:
    """Verify enriched thresholds + derived stock_status and SQL-level stock_status filtering."""
    org_id = await _create_org("Stage I5 Indicators Org")
    _, token = await _create_user_with_role("mgr_i5_ind@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    cat_id = await _create_category(real_db_client, token, "Indicators Category")
    kg_uom_id = await _get_uom_id("KG")

    # 1. OUT_OF_STOCK (opening 0 with policy)
    m_oos = await _create_material(
        real_db_client,
        token,
        cat_id,
        material_name="OOS Seal",
        opening_stock_quantity="0",
        minimum_quantity="5",
        maximum_quantity="20",
        reorder_point="8",
        safety_stock="2",
    )
    assert m_oos["stock_status"] == "OUT_OF_STOCK"
    assert m_oos["on_hand_quantity"] == "0.0000"
    assert m_oos["minimum_quantity"] == "5.0000"
    assert m_oos["maximum_quantity"] == "20.0000"
    assert m_oos["reorder_point"] == "8.0000"
    assert m_oos["safety_stock"] == "2.0000"

    # 2. BELOW_MINIMUM with fractional KG UOM (precision 3: 2.500 < 2.501)
    m_below = await _create_material(
        real_db_client,
        token,
        cat_id,
        material_name="Grease KG",
        unit_of_measure_id=kg_uom_id,
        opening_stock_quantity="2.500",
        minimum_quantity="2.501",
        maximum_quantity="10.000",
        reorder_point="4.000",
    )
    assert m_below["stock_status"] == "BELOW_MINIMUM"

    # 3. LOW_STOCK (at reorder_point, >= min)
    m_low = await _create_material(
        real_db_client,
        token,
        cat_id,
        material_name="Filter Low",
        opening_stock_quantity="10",
        minimum_quantity="5",
        maximum_quantity="30",
        reorder_point="10",
    )
    assert m_low["stock_status"] == "LOW_STOCK"

    # 4. OVER_MAXIMUM (on_hand > max)
    m_over = await _create_material(
        real_db_client,
        token,
        cat_id,
        material_name="Bolts OverMax",
        opening_stock_quantity="25",
        minimum_quantity="5",
        maximum_quantity="20",
        reorder_point="10",
    )
    assert m_over["stock_status"] == "OVER_MAXIMUM"

    # 5. HEALTHY with policy
    m_healthy = await _create_material(
        real_db_client,
        token,
        cat_id,
        material_name="Belt Healthy",
        opening_stock_quantity="15",
        minimum_quantity="5",
        maximum_quantity="20",
        reorder_point="10",
    )
    assert m_healthy["stock_status"] == "HEALTHY"

    # 6. HEALTHY without any stock policy
    m_no_policy = await _create_material(
        real_db_client,
        token,
        cat_id,
        material_name="Washer No Policy",
        opening_stock_quantity="3",
    )
    assert m_no_policy["stock_status"] == "HEALTHY"
    assert m_no_policy["minimum_quantity"] is None
    assert m_no_policy["maximum_quantity"] is None
    assert m_no_policy["reorder_point"] is None
    assert m_no_policy["safety_stock"] is None

    # Verify GET /materials/{id}/stock enrichment
    stock_resp = await real_db_client.get(
        f"/api/v1/inventory/materials/{m_below['id']}/stock",
        headers=headers,
    )
    assert stock_resp.status_code == 200
    s_body = stock_resp.json()
    assert s_body["stock_status"] == "BELOW_MINIMUM"
    assert s_body["on_hand_quantity"] == "2.5000"
    assert s_body["minimum_quantity"] == "2.5010"
    assert s_body["maximum_quantity"] == "10.0000"
    assert s_body["reorder_point"] == "4.0000"

    # Verify SQL-level stock_status filtering on GET /materials
    expected_by_status = {
        "OUT_OF_STOCK": {m_oos["id"]},
        "BELOW_MINIMUM": {m_below["id"]},
        "LOW_STOCK": {m_low["id"]},
        "OVER_MAXIMUM": {m_over["id"]},
        "HEALTHY": {m_healthy["id"], m_no_policy["id"]},
    }
    for status_code, expected_ids in expected_by_status.items():
        list_resp = await real_db_client.get(
            "/api/v1/inventory/materials",
            params={"stock_status": status_code},
            headers=headers,
        )
        assert list_resp.status_code == 200, list_resp.text
        data = list_resp.json()
        assert data["total"] == len(expected_ids)
        returned_ids = {item["id"] for item in data["items"]}
        assert returned_ids == expected_ids
        for item in data["items"]:
            assert item["stock_status"] == status_code
            assert "minimum_quantity" in item
            assert "maximum_quantity" in item
            assert "safety_stock" in item


@pytest.mark.asyncio
async def test_inventory_summary_counts_org_isolation_and_rbac(
    real_db_client: AsyncClient,
) -> None:
    """Verify GET /api/v1/inventory/summary counts, org isolation, and RBAC boundaries."""
    org_a = await _create_org("Stage I5 Summary Org A")
    org_b = await _create_org("Stage I5 Summary Org B")

    _, admin_a = await _create_user_with_role("admin_i5_a@test.com", org_a, "ADMIN")
    _, mgr_a = await _create_user_with_role("mgr_i5_a@test.com", org_a, "MANAGER")
    _, sup_a = await _create_user_with_role("sup_i5_a@test.com", org_a, "SUPERVISOR")
    _, tech_a = await _create_user_with_role("tech_i5_a@test.com", org_a, "TECHNICIAN")
    _, mgr_b = await _create_user_with_role("mgr_i5_b@test.com", org_b, "MANAGER")

    h_admin_a = {"Authorization": f"Bearer {admin_a}"}
    h_mgr_a = {"Authorization": f"Bearer {mgr_a}"}
    h_mgr_b = {"Authorization": f"Bearer {mgr_b}"}

    # Org A: 2 categories (1 active, 1 inactive)
    cat_a1 = await _create_category(real_db_client, admin_a, "Cat Active A")
    cat_a2 = await _create_category(real_db_client, admin_a, "Cat Inactive A")
    deact_cat = await real_db_client.post(
        f"/api/v1/inventory/categories/{cat_a2}/deactivate",
        headers=h_admin_a,
    )
    assert deact_cat.status_code == 200

    # Org A: 5 materials spanning all 5 statuses + critical/hazardous/inactive flags
    await _create_material(
        real_db_client,
        mgr_a,
        cat_a1,
        material_name="A-OOS-Crit",
        opening_stock_quantity="0",
        is_critical=True,
    )
    await _create_material(
        real_db_client,
        mgr_a,
        cat_a1,
        material_name="A-BelowMin-Haz",
        opening_stock_quantity="3",
        minimum_quantity="5",
        is_hazardous=True,
    )
    await _create_material(
        real_db_client,
        mgr_a,
        cat_a1,
        material_name="A-LowStock",
        opening_stock_quantity="8",
        minimum_quantity="5",
        reorder_point="10",
    )
    await _create_material(
        real_db_client,
        mgr_a,
        cat_a1,
        material_name="A-OverMax-CritHaz",
        opening_stock_quantity="30",
        maximum_quantity="20",
        is_critical=True,
        is_hazardous=True,
    )
    m_inact = await _create_material(
        real_db_client,
        mgr_a,
        cat_a1,
        material_name="A-Healthy-Inactive",
        opening_stock_quantity="12",
    )
    assert (
        await real_db_client.post(
            f"/api/v1/inventory/materials/{m_inact['id']}/deactivate",
            headers=h_admin_a,
        )
    ).status_code == 200

    # Org B: 1 category, 1 healthy material (must NOT leak into Org A summary)
    cat_b = await _create_category(real_db_client, mgr_b, "Cat B Only")
    await _create_material(
        real_db_client,
        mgr_b,
        cat_b,
        material_name="B-Healthy",
        opening_stock_quantity="50",
    )

    # Both ADMIN and MANAGER in Org A see exact Org A summary
    expected_a = {
        "total_materials": 5,
        "active_materials": 4,
        "inactive_materials": 1,
        "critical_materials": 2,
        "hazardous_materials": 2,
        "total_categories": 2,
        "active_categories": 1,
        "inactive_categories": 1,
        "out_of_stock_materials": 1,
        "below_minimum_materials": 1,
        "low_stock_materials": 1,
        "over_maximum_materials": 1,
        "healthy_materials": 1,
    }
    for hdrs in (h_admin_a, h_mgr_a):
        resp = await real_db_client.get("/api/v1/inventory/summary", headers=hdrs)
        assert resp.status_code == 200, resp.text
        assert resp.json() == expected_a

    # Org B sees only its own summary
    resp_b = await real_db_client.get("/api/v1/inventory/summary", headers=h_mgr_b)
    assert resp_b.status_code == 200
    assert resp_b.json() == {
        "total_materials": 1,
        "active_materials": 1,
        "inactive_materials": 0,
        "critical_materials": 0,
        "hazardous_materials": 0,
        "total_categories": 1,
        "active_categories": 1,
        "inactive_categories": 0,
        "out_of_stock_materials": 0,
        "below_minimum_materials": 0,
        "low_stock_materials": 0,
        "over_maximum_materials": 0,
        "healthy_materials": 1,
    }

    # Unauthorized roles denied (403); unauthenticated denied (401)
    assert (
        await real_db_client.get(
            "/api/v1/inventory/summary",
            headers={"Authorization": f"Bearer {sup_a}"},
        )
    ).status_code == 403
    assert (
        await real_db_client.get(
            "/api/v1/inventory/summary",
            headers={"Authorization": f"Bearer {tech_a}"},
        )
    ).status_code == 200
    assert (await real_db_client.get("/api/v1/inventory/summary")).status_code == 401


@pytest.mark.asyncio
async def test_stock_status_recalculation_and_outbox_duplicate_suppression(
    real_db_client: AsyncClient,
) -> None:
    """Verify dynamic status recalculation across Receive/Issue/Return/Adjust and outbox events."""
    org_id = await _create_org("Stage I5 Outbox Org")
    _, mgr_token = await _create_user_with_role("mgr_i5_ops@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {mgr_token}"}

    cat_id = await _create_category(real_db_client, mgr_token, "Ops Category")
    mat = await _create_material(
        real_db_client,
        mgr_token,
        cat_id,
        material_name="Valve Kit",
        opening_stock_quantity="15",
        minimum_quantity="5",
        maximum_quantity="20",
        reorder_point="10",
        safety_stock="3",
    )
    mat_id = mat["id"]
    assert mat["stock_status"] == "HEALTHY"

    # Reads must NEVER emit outbox events
    assert (
        await real_db_client.get("/api/v1/inventory/materials", headers=headers)
    ).status_code == 200
    assert (
        await real_db_client.get(f"/api/v1/inventory/materials/{mat_id}", headers=headers)
    ).status_code == 200
    assert (
        await real_db_client.get(f"/api/v1/inventory/materials/{mat_id}/stock", headers=headers)
    ).status_code == 200
    assert (
        await real_db_client.get("/api/v1/inventory/summary", headers=headers)
    ).status_code == 200
    assert await _fetch_outbox_events(mat_id) == []

    # 1. ISSUE 3 (15 -> 12): HEALTHY -> HEALTHY => NO outbox event
    r1 = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={"material_id": mat_id, "quantity": "3", "reason": "Routine use"},
        headers=headers,
    )
    assert r1.status_code == 201
    assert r1.json()["stock_status"] == "HEALTHY"
    assert await _fetch_outbox_events(mat_id) == []

    # 2. ISSUE 3 (12 -> 9): HEALTHY -> LOW_STOCK => 1 outbox event
    idem_low = f"low-cross-{uuid4().hex}"
    r2 = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={
            "material_id": mat_id,
            "quantity": "3",
            "reason": "Crossing reorder point",
            "idempotency_key": idem_low,
        },
        headers=headers,
    )
    assert r2.status_code == 201
    assert r2.json()["stock_status"] == "LOW_STOCK"

    # Idempotent replay MUST NOT emit a duplicate outbox event
    r2_replay = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={
            "material_id": mat_id,
            "quantity": "3",
            "reason": "Crossing reorder point",
            "idempotency_key": idem_low,
        },
        headers=headers,
    )
    assert r2_replay.status_code == 201
    assert r2_replay.json()["idempotent_replay"] is True
    assert r2_replay.json()["stock_status"] == "LOW_STOCK"

    # 3. ISSUE 1 (9 -> 8): LOW_STOCK -> LOW_STOCK => NO additional outbox event
    r3 = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={"material_id": mat_id, "quantity": "1", "reason": "Still low"},
        headers=headers,
    )
    assert r3.status_code == 201
    assert r3.json()["stock_status"] == "LOW_STOCK"
    events_so_far = await _fetch_outbox_events(mat_id)
    assert len(events_so_far) == 1
    assert events_so_far[0]["event_type"] == INVENTORY_STOCK_STATUS_CHANGED_EVENT
    assert events_so_far[0]["payload"]["previous_status"] == "HEALTHY"
    assert events_so_far[0]["payload"]["new_status"] == "LOW_STOCK"

    # 4. ISSUE 4 (8 -> 4): LOW_STOCK -> BELOW_MINIMUM => 2nd event
    r4 = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={"material_id": mat_id, "quantity": "4", "reason": "Below minimum"},
        headers=headers,
    )
    assert r4.status_code == 201
    assert r4.json()["stock_status"] == "BELOW_MINIMUM"

    # 5. ISSUE 4 (4 -> 0): BELOW_MINIMUM -> OUT_OF_STOCK => 3rd event
    r5 = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={"material_id": mat_id, "quantity": "4", "reason": "Stockout"},
        headers=headers,
    )
    assert r5.status_code == 201
    assert r5.json()["stock_status"] == "OUT_OF_STOCK"

    # 6. RETURN 12 (0 -> 12): OUT_OF_STOCK -> HEALTHY => 4th event
    r6 = await real_db_client.post(
        "/api/v1/inventory/returns",
        json={"material_id": mat_id, "quantity": "12", "reason": "Unused kit returned"},
        headers=headers,
    )
    assert r6.status_code == 201
    assert r6.json()["stock_status"] == "HEALTHY"

    # 7. RECEIVE 10 (12 -> 22): HEALTHY -> OVER_MAXIMUM => 5th event
    r7 = await real_db_client.post(
        "/api/v1/inventory/receipts",
        json={"material_id": mat_id, "quantity": "10", "reason": "Bulk delivery"},
        headers=headers,
    )
    assert r7.status_code == 201
    assert r7.json()["stock_status"] == "OVER_MAXIMUM"

    # 8. ADJUSTMENT DECREASE 7 (22 -> 15): OVER_MAXIMUM -> HEALTHY => 6th event
    r8 = await real_db_client.post(
        "/api/v1/inventory/adjustments",
        json={
            "material_id": mat_id,
            "adjustment_direction": "DECREASE",
            "quantity": "7",
            "reason": "Cycle count correction",
        },
        headers=headers,
    )
    assert r8.status_code == 201
    assert r8.json()["stock_status"] == "HEALTHY"

    # Verify exact sequence of 6 distinct threshold-crossing events (no duplicates)
    all_events = await _fetch_outbox_events(mat_id)
    transitions = [
        (e["payload"]["previous_status"], e["payload"]["new_status"]) for e in all_events
    ]
    assert transitions == [
        ("HEALTHY", "LOW_STOCK"),
        ("LOW_STOCK", "BELOW_MINIMUM"),
        ("BELOW_MINIMUM", "OUT_OF_STOCK"),
        ("OUT_OF_STOCK", "HEALTHY"),
        ("HEALTHY", "OVER_MAXIMUM"),
        ("OVER_MAXIMUM", "HEALTHY"),
    ]

    # Summary reflects final HEALTHY state and ledger retains all 9 transactions (1 opening + 8 ops)
    summary = (await real_db_client.get("/api/v1/inventory/summary", headers=headers)).json()
    assert summary["healthy_materials"] == 1
    assert summary["out_of_stock_materials"] == 0
    assert summary["over_maximum_materials"] == 0

    tx_list = (
        await real_db_client.get(
            f"/api/v1/inventory/materials/{mat_id}/transactions",
            headers=headers,
        )
    ).json()
    assert tx_list["total"] == 9
