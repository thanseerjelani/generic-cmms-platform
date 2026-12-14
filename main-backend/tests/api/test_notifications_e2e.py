"""End-to-end verification tests for Supervisor PM RBAC, recipient resolution, and WO notification events."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.events.models import OutboxEvent
from tests.api.test_work_orders_phase4 import INTERNAL_KEY, _seed_wo_core_fixture


@pytest.mark.anyio
async def test_supervisor_pm_rbac_recipient_resolver_and_wo_notification_recipients(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Verify Supervisor PM permissions, internal recipient resolver, and WO notification recipients."""
    fx = await _seed_wo_core_fixture(require_verification=False, require_approval=False)
    org_id = fx["org_id"]
    mgr_id = fx["manager_id"]
    sup_id = fx["supervisor_id"]
    tech_id = fx["tech_id"]
    mgr_token = fx["manager_token"]
    sup_token = fx["supervisor_token"]
    tech_token = fx["tech_token"]

    # 1. Supervisor now has pm.assignments.create, pm.assignments.activate, and pm.assignments.pause
    for perm in ("pm.assignments.create", "pm.assignments.activate", "pm.assignments.pause"):
        auth_res = await real_db_client.post(
            "/internal/pm/authorize",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {sup_token}",
            },
            json={"required_permission": perm},
        )
        assert auth_res.status_code == 200
        assert auth_res.json()["authorized"] is True

    # 1b. Verify built-in ADMIN has all permissions, built-in TECHNICIAN has no assets.* permissions,
    #     and TECHNICIAN has ASSIGNED_ONLY PM scope while SUPERVISOR has ORG_SCOPED PM scope.
    settings = get_settings()
    check_engine = create_async_engine(settings.async_database_url)
    check_sf = async_sessionmaker(bind=check_engine, class_=AsyncSession, expire_on_commit=False)
    async with check_sf() as session:
        total_perms = (
            await session.execute(text("SELECT count(*) FROM core.permissions"))
        ).scalar_one()
        admin_perms = (
            await session.execute(
                text(
                    """
                    SELECT count(*)
                    FROM core.role_permissions rp
                    JOIN core.roles r ON r.id = rp.role_id
                    WHERE r.code = 'ADMIN' AND r.is_system = TRUE AND r.organization_id IS NULL
                    """
                )
            )
        ).scalar_one()
        assert admin_perms == total_perms

        tech_asset_perms = (
            await session.execute(
                text(
                    """
                    SELECT count(*)
                    FROM core.role_permissions rp
                    JOIN core.roles r ON r.id = rp.role_id
                    JOIN core.permissions p ON p.id = rp.permission_id
                    WHERE r.code = 'TECHNICIAN'
                      AND r.is_system = TRUE
                      AND r.organization_id IS NULL
                      AND (p.code LIKE 'assets.%' OR p.code LIKE 'checklists.%')
                    """
                )
            )
        ).scalar_one()
        assert tech_asset_perms == 0
    await check_engine.dispose()

    tech_pm_auth = await real_db_client.post(
        "/internal/pm/authorize",
        headers={
            "X-Internal-Service-Key": INTERNAL_KEY,
            "X-User-Authorization": f"Bearer {tech_token}",
        },
        json={"required_permission": "pm.occurrences.view"},
    )
    assert tech_pm_auth.status_code == 200
    assert tech_pm_auth.json()["visibility_scope"] == "ASSIGNED_ONLY"

    sup_pm_auth = await real_db_client.post(
        "/internal/pm/authorize",
        headers={
            "X-Internal-Service-Key": INTERNAL_KEY,
            "X-User-Authorization": f"Bearer {sup_token}",
        },
        json={"required_permission": "pm.occurrences.view"},
    )
    assert sup_pm_auth.status_code == 200
    assert sup_pm_auth.json()["visibility_scope"] == "ORG_SCOPED"

    # 2. Internal recipient resolver returns MANAGER + SUPERVISOR + assigned TECHNICIAN (excluding actor)
    rec_res = await real_db_client.post(
        "/internal/pm/notification-recipients",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
        json={
            "organization_id": str(org_id),
            "assignee_type": "USER",
            "assignee_user_id": str(tech_id),
            "exclude_user_id": str(mgr_id),
        },
    )
    assert rec_res.status_code == 200
    resolved_ids = set(rec_res.json()["recipient_user_ids"])
    assert str(sup_id) in resolved_ids
    assert str(tech_id) in resolved_ids
    assert str(mgr_id) not in resolved_ids

    # 3. Create a manual Work Order on fx["asset_id"], assign to tech, tech starts & completes, sup closes
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    asset_id = fx["asset_id"]
    wo_id = uuid4()
    now = datetime.now(timezone.utc)
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.work_orders (
                    id, organization_id, work_order_number, title, work_type, priority,
                    source_type, asset_id, location_id, status, requires_verification, requires_approval,
                    created_at, updated_at
                )
                SELECT
                    :id, :org_id, :num, 'Manual Bearing Check', 'CORRECTIVE', 'HIGH',
                    'MANUAL', a.id, a.location_id, 'OPEN', FALSE, FALSE, :now, :now
                FROM core.assets a
                WHERE a.id = :asset_id
                """
            ),
            {
                "id": wo_id,
                "org_id": org_id,
                "num": f"WO-{uuid4().hex[:6]}",
                "asset_id": asset_id,
                "now": now,
            },
        )
        await session.commit()

    mgr_hdr = {"Authorization": f"Bearer {mgr_token}"}
    tech_hdr = {"Authorization": f"Bearer {tech_token}"}
    sup_hdr = {"Authorization": f"Bearer {sup_token}"}

    # Manager assigns to Technician -> Supervisor & Technician notified
    r_assign = await real_db_client.post(
        f"/api/v1/work-orders/{wo_id}/assignments",
        headers=mgr_hdr,
        json={"assignee_type": "USER", "user_id": str(tech_id)},
    )
    assert r_assign.status_code == 200

    # Technician starts & completes -> Manager & Supervisor notified
    assert (
        await real_db_client.post(f"/api/v1/work-orders/{wo_id}/start", headers=tech_hdr)
    ).status_code == 200
    r_comp = await real_db_client.post(
        f"/api/v1/work-orders/{wo_id}/completion",
        headers=tech_hdr,
        json={"notes": "Done"},
    )
    assert r_comp.status_code == 200
    assert r_comp.json()["status"] == "COMPLETED"

    # Supervisor sees COMPLETED status
    r_sup_detail = await real_db_client.get(
        f"/api/v1/work-orders/{wo_id}",
        headers=sup_hdr,
    )
    assert r_sup_detail.status_code == 200
    assert r_sup_detail.json()["status"] == "COMPLETED"

    # Supervisor closes -> Manager & Technician notified, status is CLOSED for all
    r_close = await real_db_client.post(
        f"/api/v1/work-orders/{wo_id}/close",
        headers=sup_hdr,
        json={"notes": "Verified and closed"},
    )
    assert r_close.status_code == 200
    assert r_close.json()["status"] == "CLOSED"

    async with sf() as session:
        events = list(
            (
                await session.execute(
                    select(OutboxEvent)
                    .where(OutboxEvent.aggregate_id == str(wo_id))
                    .order_by(OutboxEvent.created_at.asc())
                )
            )
            .scalars()
            .all()
        )
        by_type = {ev.event_type: ev.payload for ev in events}
        assert {str(sup_id), str(tech_id)}.issubset(
            set(by_type["work_order.assigned.v1"]["recipient_user_ids"])
        )
        assert {str(mgr_id), str(sup_id)}.issubset(
            set(by_type["work_order.started.v1"]["recipient_user_ids"])
        )
        assert {str(mgr_id), str(sup_id)}.issubset(
            set(by_type["work_order.completed.v1"]["recipient_user_ids"])
        )
        assert {str(mgr_id), str(tech_id)}.issubset(
            set(by_type["work_order.closed.v1"]["recipient_user_ids"])
        )

    # 4. Daily overdue Work Order scanner emits work_order.overdue.v1 once per day
    from datetime import timedelta
    from app.modules.work_orders.overdue_notifier import scan_and_enqueue_overdue_work_orders

    overdue_wo_id = uuid4()
    past_due = now - timedelta(days=1)
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.work_orders (
                    id, organization_id, work_order_number, title, work_type, priority,
                    source_type, asset_id, location_id, status, requires_verification,
                    requires_approval, due_at, created_at, updated_at
                )
                SELECT
                    :id, :org_id, :num, 'Overdue Bearing Check', 'CORRECTIVE', 'HIGH',
                    'MANUAL', a.id, a.location_id, 'ASSIGNED', FALSE, FALSE, :due_at, :now, :now
                FROM core.assets a
                WHERE a.id = :asset_id
                """
            ),
            {
                "id": overdue_wo_id,
                "org_id": org_id,
                "num": f"WO-{uuid4().hex[:6]}",
                "asset_id": asset_id,
                "due_at": past_due,
                "now": now,
            },
        )
        await session.execute(
            text(
                """
                INSERT INTO core.work_order_assignments (
                    id, work_order_id, organization_id, assignee_type, user_id, is_active, assigned_at
                )
                VALUES (:id, :wo_id, :org_id, 'USER', :user_id, TRUE, :now)
                """
            ),
            {
                "id": uuid4(),
                "wo_id": overdue_wo_id,
                "org_id": org_id,
                "user_id": tech_id,
                "now": now,
            },
        )
        await session.commit()

    async with sf() as session:
        assert await scan_and_enqueue_overdue_work_orders(session, now_utc=now) == 1
        # Running again on the same day must be idempotent (0 new events)
        assert await scan_and_enqueue_overdue_work_orders(session, now_utc=now) == 0

    await engine.dispose()
