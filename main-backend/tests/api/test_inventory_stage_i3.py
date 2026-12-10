"""Focused integration tests for Parts Inventory Stage I-3 (Global Stock Operations) on cmms_test.

Covers all 14 required areas:
1. Receipt increases stock correctly.
2. Issue decreases stock correctly.
3. Return increases stock correctly.
4. Positive and negative adjustments work correctly.
5. Mandatory adjustment reasons (and issue/return requirements) enforced.
6. Negative final stock rejected (issue & negative adjustment).
7. UOM decimal precision enforced.
8. Concurrent stock operations cannot corrupt global balance (SELECT ... FOR UPDATE).
9. Duplicate idempotency keys do not double-post (sequential + concurrent + mismatch conflict).
10. Stock balance and ledger roll back atomically on failure.
11. Posted transaction history cannot be modified or deleted through APIs.
12. Admin and Manager authorization enforced (and unauthorized roles denied).
13. Cross-organization access rejected.
14. Migration 0022 backfill, ledger reconciliation failure guard, and downgrade/re-upgrade.
"""

from __future__ import annotations

import asyncio
import re
from decimal import Decimal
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
from app.modules.inventory.repositories.stock_repository import StockRepository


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
                "name": f"Stage3 {role_code} User",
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


async def _setup_material(
    client: AsyncClient,
    token: str,
    *,
    name: str = "SKF Bearing 6205",
    uom_code: str = "PCS",
    inventory_type: str = "INTERNAL",
    opening_stock: str = "10",
) -> dict[str, object]:
    headers = {"Authorization": f"Bearer {token}"}
    cat_resp = await client.post(
        "/api/v1/inventory/categories",
        json={"name": f"Cat-{uuid4().hex[:6]}"},
        headers=headers,
    )
    assert cat_resp.status_code == 201
    cat_id = cat_resp.json()["id"]

    uoms_resp = await client.get("/api/v1/inventory/uoms", headers=headers)
    assert uoms_resp.status_code == 200
    uom_id = next(u["id"] for u in uoms_resp.json()["items"] if u["code"] == uom_code)

    mat_resp = await client.post(
        "/api/v1/inventory/materials",
        json={
            "material_name": name,
            "category_id": cat_id,
            "inventory_type": inventory_type,
            "unit_of_measure_id": uom_id,
            "opening_stock_quantity": opening_stock,
        },
        headers=headers,
    )
    assert mat_resp.status_code == 201
    return mat_resp.json()


@pytest.mark.anyio
async def test_receive_issue_return_adjust_lifecycle_and_ledger_reconciliation(
    real_db_client: AsyncClient,
) -> None:
    """Verify Receipt, Issue, Return, and Positive/Negative Adjustments maintain accurate
    balances, signed deltas, balance_after snapshots, actor audit, and ledger sum equality.
    """
    org_id = await _create_org("Stock Lifecycle Org")
    admin, admin_token = await _create_user_with_role("admin_stk@test.com", org_id, "ADMIN")
    mgr, mgr_token = await _create_user_with_role("mgr_stk@test.com", org_id, "MANAGER")
    h_admin = {"Authorization": f"Bearer {admin_token}"}
    h_mgr = {"Authorization": f"Bearer {mgr_token}"}

    # Test with EXTERNAL material too (must follow identical stock rules)
    mat = await _setup_material(
        real_db_client,
        mgr_token,
        name="Hydraulic Oil VG46",
        uom_code="LTR",
        inventory_type="EXTERNAL",
        opening_stock="10.000",
    )
    mat_id = str(mat["id"])

    # 1. Receipt (+15.500 -> 25.500) as ADMIN
    r1 = await real_db_client.post(
        "/api/v1/inventory/receipts",
        json={
            "material_id": mat_id,
            "quantity": "15.500",
            "reason": "Replenishment delivery",
            "reference_text": "DEL-2026-101",
        },
        headers=h_admin,
    )
    assert r1.status_code == 201
    b1 = r1.json()
    assert b1["idempotent_replay"] is False
    assert re.match(r"^INVTX-\d{6,}$", b1["transaction"]["transaction_number"])
    assert b1["transaction"]["transaction_type"] == "RECEIPT"
    assert b1["transaction"]["adjustment_direction"] is None
    assert Decimal(b1["transaction"]["quantity"]) == Decimal("15.500")
    assert Decimal(b1["transaction"]["quantity_delta"]) == Decimal("15.500")
    assert Decimal(b1["transaction"]["balance_after"]) == Decimal("25.500")
    assert b1["transaction"]["reference_text"] == "DEL-2026-101"
    assert b1["transaction"]["created_by_user_id"] == str(admin.id)
    assert Decimal(b1["stock_balance"]["on_hand_quantity"]) == Decimal("25.500")
    assert b1["stock_balance"]["version"] == 2

    # 2. Issue (-8.250 -> 17.250) as MANAGER
    r2 = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={
            "material_id": mat_id,
            "quantity": "8.250",
            "reason": "Press line hydraulic top-up",
            "reference_text": "ISS-44",
        },
        headers=h_mgr,
    )
    assert r2.status_code == 201
    b2 = r2.json()
    assert b2["transaction"]["transaction_type"] == "ISSUE"
    assert Decimal(b2["transaction"]["quantity"]) == Decimal("8.250")
    assert Decimal(b2["transaction"]["quantity_delta"]) == Decimal("-8.250")
    assert Decimal(b2["transaction"]["balance_after"]) == Decimal("17.250")
    assert b2["transaction"]["created_by_user_id"] == str(mgr.id)
    assert Decimal(b2["stock_balance"]["on_hand_quantity"]) == Decimal("17.250")
    assert b2["stock_balance"]["version"] == 3

    # 3. Return (+2.750 -> 20.000) as MANAGER
    r3 = await real_db_client.post(
        "/api/v1/inventory/returns",
        json={
            "material_id": mat_id,
            "quantity": "2.750",
            "reference_text": "RET-44",
        },
        headers=h_mgr,
    )
    assert r3.status_code == 201
    b3 = r3.json()
    assert b3["transaction"]["transaction_type"] == "RETURN"
    assert Decimal(b3["transaction"]["quantity_delta"]) == Decimal("2.750")
    assert Decimal(b3["transaction"]["balance_after"]) == Decimal("20.000")
    assert Decimal(b3["stock_balance"]["on_hand_quantity"]) == Decimal("20.000")
    assert b3["stock_balance"]["version"] == 4

    # 4. Positive Adjustment (+5.000 -> 25.000) as ADMIN
    r4 = await real_db_client.post(
        "/api/v1/inventory/adjustments",
        json={
            "material_id": mat_id,
            "adjustment_direction": "INCREASE",
            "quantity": "5.000",
            "reason": "Annual physical cycle count surplus",
        },
        headers=h_admin,
    )
    assert r4.status_code == 201
    b4 = r4.json()
    assert b4["transaction"]["transaction_type"] == "ADJUSTMENT"
    assert b4["transaction"]["adjustment_direction"] == "INCREASE"
    assert Decimal(b4["transaction"]["quantity_delta"]) == Decimal("5.000")
    assert Decimal(b4["transaction"]["balance_after"]) == Decimal("25.000")
    assert Decimal(b4["stock_balance"]["on_hand_quantity"]) == Decimal("25.000")
    assert b4["stock_balance"]["version"] == 5

    # 5. Negative Adjustment (-4.500 -> 20.500) as MANAGER
    r5 = await real_db_client.post(
        "/api/v1/inventory/adjustments",
        json={
            "material_id": mat_id,
            "adjustment_direction": "DECREASE",
            "quantity": "4.500",
            "reason": "Spillage write-off confirmed by count",
        },
        headers=h_mgr,
    )
    assert r5.status_code == 201
    b5 = r5.json()
    assert b5["transaction"]["transaction_type"] == "ADJUSTMENT"
    assert b5["transaction"]["adjustment_direction"] == "DECREASE"
    assert Decimal(b5["transaction"]["quantity_delta"]) == Decimal("-4.500")
    assert Decimal(b5["transaction"]["balance_after"]) == Decimal("20.500")
    assert Decimal(b5["stock_balance"]["on_hand_quantity"]) == Decimal("20.500")
    assert b5["stock_balance"]["version"] == 6

    # 6. Verify ledger reconciliation: SUM(quantity_delta) == current on_hand_quantity
    hist = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/transactions",
        headers=h_admin,
    )
    assert hist.status_code == 200
    assert hist.json()["total"] == 6  # opening + 5 movements
    ledger_sum = sum(Decimal(item["quantity_delta"]) for item in hist.json()["items"])
    assert ledger_sum == Decimal("20.500")

    stock = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/stock",
        headers=h_mgr,
    )
    assert stock.status_code == 200
    assert Decimal(stock.json()["stock_balance"]["on_hand_quantity"]) == ledger_sum


@pytest.mark.anyio
async def test_negative_stock_precision_reasons_inactive_and_immutability(
    real_db_client: AsyncClient,
) -> None:
    """Verify negative stock rejection, mandatory reasons, UOM precision, inactive material
    protection, and posted transaction immutability.
    """
    org_id = await _create_org("Stock Guards Org")
    _, token = await _create_user_with_role("mgr_guard@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    mat = await _setup_material(
        real_db_client,
        token,
        name="Precision Bearing",
        uom_code="PCS",
        opening_stock="5",
    )
    mat_id = str(mat["id"])

    # 1. Issue exceeding stock -> 409 INSUFFICIENT_STOCK
    over_issue = await real_db_client.post(
        "/api/v1/inventory/issues",
        json={"material_id": mat_id, "quantity": "6", "reason": "Over-issue attempt"},
        headers=headers,
    )
    assert over_issue.status_code == 409
    assert over_issue.json()["error"] == "INSUFFICIENT_STOCK"

    # 2. Negative adjustment exceeding stock -> 409 INSUFFICIENT_STOCK
    over_adj = await real_db_client.post(
        "/api/v1/inventory/adjustments",
        json={
            "material_id": mat_id,
            "adjustment_direction": "DECREASE",
            "quantity": "10",
            "reason": "Count mismatch",
        },
        headers=headers,
    )
    assert over_adj.status_code == 409
    assert over_adj.json()["error"] == "INSUFFICIENT_STOCK"

    # 3. UOM precision enforced (PCS precision 0 rejects 1.5)
    bad_prec = await real_db_client.post(
        "/api/v1/inventory/receipts",
        json={"material_id": mat_id, "quantity": "1.5"},
        headers=headers,
    )
    assert bad_prec.status_code == 422
    assert bad_prec.json()["error"] == "INVALID_QUANTITY_PRECISION"

    # 4. Mandatory adjustment reason enforced (422)
    assert (
        await real_db_client.post(
            "/api/v1/inventory/adjustments",
            json={
                "material_id": mat_id,
                "adjustment_direction": "INCREASE",
                "quantity": "1",
                "reason": "   ",
            },
            headers=headers,
        )
    ).status_code == 422

    # Return without reason or reference rejected (422)
    assert (
        await real_db_client.post(
            "/api/v1/inventory/returns",
            json={"material_id": mat_id, "quantity": "1"},
            headers=headers,
        )
    ).status_code == 422

    # Balance and ledger unchanged after all rejected attempts
    stock_check = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/stock",
        headers=headers,
    )
    assert Decimal(stock_check.json()["stock_balance"]["on_hand_quantity"]) == Decimal("5")
    tx_check = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/transactions",
        headers=headers,
    )
    assert tx_check.json()["total"] == 1
    tx_id = tx_check.json()["items"][0]["id"]

    # 5. Posted transaction history cannot be modified or deleted via APIs
    assert (
        await real_db_client.delete(
            f"/api/v1/inventory/materials/{mat_id}/transactions",
            headers=headers,
        )
    ).status_code == 405
    assert (
        await real_db_client.patch(
            f"/api/v1/inventory/transactions/{tx_id}",
            json={"quantity": "999"},
            headers=headers,
        )
    ).status_code in (404, 405)
    assert (
        await real_db_client.delete(
            f"/api/v1/inventory/transactions/{tx_id}",
            headers=headers,
        )
    ).status_code in (404, 405)

    # 6. Inactive material cannot accept stock mutations -> 409 MATERIAL_INACTIVE
    await real_db_client.post(f"/api/v1/inventory/materials/{mat_id}/deactivate", headers=headers)
    inactive_resp = await real_db_client.post(
        "/api/v1/inventory/receipts",
        json={"material_id": mat_id, "quantity": "5"},
        headers=headers,
    )
    assert inactive_resp.status_code == 409
    assert inactive_resp.json()["error"] == "MATERIAL_INACTIVE"


@pytest.mark.anyio
async def test_concurrent_stock_operations_preserve_balance_integrity(
    real_db_client: AsyncClient,
) -> None:
    """Verify SELECT ... FOR UPDATE prevents lost updates and prevents oversubscription
    under concurrent stock receipts and issues.
    """
    org_id = await _create_org("Concurrency Org")
    _, token = await _create_user_with_role("mgr_conc_stk@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    mat = await _setup_material(
        real_db_client,
        token,
        name="Concurrent Seal Kit",
        uom_code="PCS",
        opening_stock="10",
    )
    mat_id = str(mat["id"])

    # 1. Fire 6 concurrent issues of 3 PCS each (18 requested vs 10 on hand)
    async def _issue_three(i: int) -> int:
        resp = await real_db_client.post(
            "/api/v1/inventory/issues",
            json={"material_id": mat_id, "quantity": "3", "reason": f"Concurrent issue {i}"},
            headers=headers,
        )
        return resp.status_code

    statuses = await asyncio.gather(*[_issue_three(i) for i in range(6)])
    assert statuses.count(201) == 3
    assert statuses.count(409) == 3

    stock_after_issues = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/stock",
        headers=headers,
    )
    assert Decimal(stock_after_issues.json()["stock_balance"]["on_hand_quantity"]) == Decimal("1")

    # 2. Fire 10 concurrent receipts of 2 PCS each -> zero lost updates (1 + 20 = 21)
    async def _receive_two(i: int) -> int:
        resp = await real_db_client.post(
            "/api/v1/inventory/receipts",
            json={"material_id": mat_id, "quantity": "2", "reference_text": f"BATCH-{i}"},
            headers=headers,
        )
        return resp.status_code

    rcpt_statuses = await asyncio.gather(*[_receive_two(i) for i in range(10)])
    assert all(code == 201 for code in rcpt_statuses)

    final_stock = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/stock",
        headers=headers,
    )
    assert Decimal(final_stock.json()["stock_balance"]["on_hand_quantity"]) == Decimal("21")
    # 1 opening + 3 successful issues + 10 receipts => version = 1 + 13 = 14
    assert final_stock.json()["stock_balance"]["version"] == 14

    tx_list = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/transactions",
        params={"page_size": 50},
        headers=headers,
    )
    assert tx_list.json()["total"] == 14
    assert sum(Decimal(t["quantity_delta"]) for t in tx_list.json()["items"]) == Decimal("21")


@pytest.mark.anyio
async def test_idempotency_replay_concurrent_retries_and_conflict_detection(
    real_db_client: AsyncClient,
) -> None:
    """Verify duplicate idempotency keys (sequential and concurrent, body or header)
    never double-post stock, while mismatched reuse returns 409 IDEMPOTENCY_KEY_CONFLICT.
    """
    org_id = await _create_org("Idempotency Org")
    _, token = await _create_user_with_role("mgr_idem@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    mat = await _setup_material(
        real_db_client,
        token,
        name="Filter Cartridge",
        uom_code="PCS",
        opening_stock="0",
    )
    mat_id = str(mat["id"])

    # 1. Sequential idempotent replay via body key
    payload = {
        "material_id": mat_id,
        "quantity": "12",
        "reason": "Initial dock receipt",
        "idempotency_key": "rcpt-key-001",
    }
    first = await real_db_client.post("/api/v1/inventory/receipts", json=payload, headers=headers)
    assert first.status_code == 201
    assert first.json()["idempotent_replay"] is False
    tx_num = first.json()["transaction"]["transaction_number"]

    second = await real_db_client.post("/api/v1/inventory/receipts", json=payload, headers=headers)
    assert second.status_code == 201
    assert second.json()["idempotent_replay"] is True
    assert second.json()["transaction"]["transaction_number"] == tx_num
    assert Decimal(second.json()["stock_balance"]["on_hand_quantity"]) == Decimal("12")

    # 2. Reusing the same key with a different quantity -> 409 IDEMPOTENCY_KEY_CONFLICT
    conflict = await real_db_client.post(
        "/api/v1/inventory/receipts",
        json={
            "material_id": mat_id,
            "quantity": "99",
            "idempotency_key": "rcpt-key-001",
        },
        headers=headers,
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"] == "IDEMPOTENCY_KEY_CONFLICT"

    # 3. Conflicting header vs body idempotency key -> 422
    mismatch_hdr = await real_db_client.post(
        "/api/v1/inventory/receipts",
        json={"material_id": mat_id, "quantity": "5", "idempotency_key": "body-key"},
        headers={**headers, "Idempotency-Key": "header-key"},
    )
    assert mismatch_hdr.status_code == 422

    # 4. Concurrent identical retries via Idempotency-Key header -> posted exactly ONCE
    async def _retry_issue() -> dict[str, object]:
        r = await real_db_client.post(
            "/api/v1/inventory/issues",
            json={"material_id": mat_id, "quantity": "4", "reason": "Retryable issue"},
            headers={**headers, "Idempotency-Key": "issue-hdr-concurrent-01"},
        )
        assert r.status_code == 201
        return r.json()

    results = await asyncio.gather(*[_retry_issue() for _ in range(5)])
    tx_numbers = {res["transaction"]["transaction_number"] for res in results}
    assert len(tx_numbers) == 1
    assert sum(1 for res in results if res["idempotent_replay"] is False) == 1

    # Final balance must be 12 - 4 = 8 (never double-posted)
    stock = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/stock",
        headers=headers,
    )
    assert Decimal(stock.json()["stock_balance"]["on_hand_quantity"]) == Decimal("8")
    txs = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/transactions",
        headers=headers,
    )
    assert txs.json()["total"] == 2


@pytest.mark.anyio
async def test_atomic_rollback_on_ledger_failure_preserves_balance(
    real_db_client: AsyncClient,
) -> None:
    """Verify stock balance update and ledger insert roll back together on failure."""
    org_id = await _create_org("Stock Rollback Org")
    _, token = await _create_user_with_role("mgr_stk_rb@test.com", org_id, "MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    mat = await _setup_material(
        real_db_client,
        token,
        name="Drive Belt",
        uom_code="PCS",
        opening_stock="10",
    )
    mat_id = str(mat["id"])

    async def _fail_tx(*_args: object, **_kwargs: object) -> None:
        raise RuntimeError("Simulated ledger write failure")

    with patch.object(StockRepository, "create_transaction", side_effect=_fail_tx):
        with pytest.raises(RuntimeError, match="Simulated ledger write failure"):
            await real_db_client.post(
                "/api/v1/inventory/issues",
                json={"material_id": mat_id, "quantity": "4", "reason": "Should roll back"},
                headers=headers,
            )

    # Confirm balance remained 10 (version 1) and no extra transaction was persisted
    stock = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/stock",
        headers=headers,
    )
    assert Decimal(stock.json()["stock_balance"]["on_hand_quantity"]) == Decimal("10")
    assert stock.json()["stock_balance"]["version"] == 1
    txs = await real_db_client.get(
        f"/api/v1/inventory/materials/{mat_id}/transactions",
        headers=headers,
    )
    assert txs.json()["total"] == 1


@pytest.mark.anyio
async def test_stock_operations_rbac_and_cross_organization_isolation(
    real_db_client: AsyncClient,
) -> None:
    """Verify ADMIN & MANAGER authorization, unauthorized role denials, and org isolation."""
    org_a = await _create_org("Stock RBAC Org A")
    org_b = await _create_org("Stock RBAC Org B")

    _, admin_a = await _create_user_with_role("admin_sa@test.com", org_a, "ADMIN")
    _, mgr_a = await _create_user_with_role("mgr_sa@test.com", org_a, "MANAGER")
    _, sup_a = await _create_user_with_role("sup_sa@test.com", org_a, "SUPERVISOR")
    _, tech_a = await _create_user_with_role("tech_sa@test.com", org_a, "TECHNICIAN")
    _, mgr_b = await _create_user_with_role("mgr_sb@test.com", org_b, "MANAGER")

    mat = await _setup_material(
        real_db_client,
        admin_a,
        name="Coupling Spider",
        uom_code="PCS",
        opening_stock="10",
    )
    mat_id = str(mat["id"])

    # Unauthorized roles denied all 4 stock endpoints (403)
    for denied_token in (sup_a, tech_a):
        dh = {"Authorization": f"Bearer {denied_token}"}
        assert (
            await real_db_client.post(
                "/api/v1/inventory/receipts",
                json={"material_id": mat_id, "quantity": "1"},
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.post(
                "/api/v1/inventory/issues",
                json={"material_id": mat_id, "quantity": "1", "reason": "Denied"},
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.post(
                "/api/v1/inventory/returns",
                json={"material_id": mat_id, "quantity": "1", "reason": "Denied"},
                headers=dh,
            )
        ).status_code == 403
        assert (
            await real_db_client.post(
                "/api/v1/inventory/adjustments",
                json={
                    "material_id": mat_id,
                    "adjustment_direction": "INCREASE",
                    "quantity": "1",
                    "reason": "Denied",
                },
                headers=dh,
            )
        ).status_code == 403

    # Cross-org MANAGER denied with 404 on all 4 endpoints
    h_mgr_b = {"Authorization": f"Bearer {mgr_b}"}
    assert (
        await real_db_client.post(
            "/api/v1/inventory/receipts",
            json={"material_id": mat_id, "quantity": "1"},
            headers=h_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.post(
            "/api/v1/inventory/issues",
            json={"material_id": mat_id, "quantity": "1", "reason": "Cross org"},
            headers=h_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.post(
            "/api/v1/inventory/returns",
            json={"material_id": mat_id, "quantity": "1", "reason": "Cross org"},
            headers=h_mgr_b,
        )
    ).status_code == 404
    assert (
        await real_db_client.post(
            "/api/v1/inventory/adjustments",
            json={
                "material_id": mat_id,
                "adjustment_direction": "DECREASE",
                "quantity": "1",
                "reason": "Cross org",
            },
            headers=h_mgr_b,
        )
    ).status_code == 404

    # Both ADMIN and MANAGER in Org A succeed
    assert (
        await real_db_client.post(
            "/api/v1/inventory/receipts",
            json={"material_id": mat_id, "quantity": "5"},
            headers={"Authorization": f"Bearer {mgr_a}"},
        )
    ).status_code == 201
    assert (
        await real_db_client.post(
            "/api/v1/inventory/issues",
            json={"material_id": mat_id, "quantity": "2", "reason": "Admin issue"},
            headers={"Authorization": f"Bearer {admin_a}"},
        )
    ).status_code == 201


@pytest.mark.anyio
async def test_migration_0025_backfill_reconciliation_and_downgrade_on_cmms_test(
    clean_db: None,
) -> None:
    """Verify migration 0025:
    1. Deterministically backfills existing pre-0025 transactions (quantity_delta & balance_after).
    2. Fails safely when existing stock_balances does not reconcile with transactions.
    3. Cleanly downgrades to 0024 and re-upgrades to 0025 (then head 0026) on cmms_test.
    """
    settings = get_settings()
    assert settings.postgres_db == "cmms_test"

    backend_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))

    # Downgrade to 0024 first
    command.downgrade(alembic_cfg, "0024")

    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    cat_id = uuid4()
    mat_id = uuid4()
    async with session_factory() as session:
        uom_id = (
            await session.execute(
                text("SELECT id FROM inventory.units_of_measure WHERE code = 'PCS';")
            )
        ).scalar_one()
        kg_id = (
            await session.execute(
                text("SELECT id FROM inventory.units_of_measure WHERE code = 'KG';")
            )
        ).scalar_one()
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, 'Backfill Org', 'Manufacturing', 'IN');"
            ),
            {"id": org_id},
        )
        await session.execute(
            text(
                "INSERT INTO inventory.material_categories (id, organization_id, name) "
                "VALUES (:id, :org_id, 'Backfill Cat');"
            ),
            {"id": cat_id, "org_id": org_id},
        )
        await session.execute(
            text(
                """
                INSERT INTO inventory.materials (
                    id, material_code, organization_id, material_name, category_id,
                    unit_of_measure_id, weight_unit_id
                ) VALUES (
                    :id, 'MAT-900001', :org_id, 'Backfill Bearing', :cat_id, :uom_id, :kg_id
                );
                """
            ),
            {"id": mat_id, "org_id": org_id, "cat_id": cat_id, "uom_id": uom_id, "kg_id": kg_id},
        )
        # Insert deliberately mismatched balance (99 != 25) to prove fail-safe reconciliation abort
        await session.execute(
            text(
                "INSERT INTO inventory.stock_balances (material_id, on_hand_quantity) "
                "VALUES (:mat_id, 99);"
            ),
            {"mat_id": mat_id},
        )
        await session.execute(
            text(
                """
                INSERT INTO inventory.inventory_transactions (
                    transaction_number, organization_id, material_id, transaction_type,
                    quantity, unit_of_measure_id, reason_code
                ) VALUES (
                    'INVTX-900001', :org_id, :mat_id, 'RECEIPT', 25, :uom_id, 'OPENING_BALANCE'
                );
                """
            ),
            {"org_id": org_id, "mat_id": mat_id, "uom_id": uom_id},
        )
        await session.commit()

    # Mismatched ledger vs balance MUST abort upgrade safely
    with pytest.raises(RuntimeError, match="does not reconcile"):
        command.upgrade(alembic_cfg, "0025")

    # Fix balance to reconcile (25) and verify clean deterministic backfill
    async with session_factory() as session:
        await session.execute(
            text(
                "UPDATE inventory.stock_balances SET on_hand_quantity = 25 "
                "WHERE material_id = :mat_id;"
            ),
            {"mat_id": mat_id},
        )
        await session.commit()

    command.upgrade(alembic_cfg, "0025")

    async with session_factory() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == "0025"

        row = (
            await session.execute(
                text(
                    "SELECT quantity, quantity_delta, balance_after, adjustment_direction "
                    "FROM inventory.inventory_transactions "
                    "WHERE transaction_number = 'INVTX-900001';"
                )
            )
        ).one()
        assert Decimal(row.quantity) == Decimal("25")
        assert Decimal(row.quantity_delta) == Decimal("25")
        assert Decimal(row.balance_after) == Decimal("25")
        assert row.adjustment_direction is None

    # Restore cmms_test back to current linear head
    command.upgrade(alembic_cfg, "head")
    expected_head = ScriptDirectory.from_config(alembic_cfg).get_current_head()
    async with session_factory() as session:
        head_rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert head_rev == expected_head

    await engine.dispose()
