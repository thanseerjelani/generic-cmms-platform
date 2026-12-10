"""Stage S6 — Core Work Order Register API, Filtering, Sorting & Enrichment Tests."""

from __future__ import annotations

import json
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.work_orders.models import WorkOrder
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_work_orders_phase4 import (
    _make_pm_command_envelope,
    _seed_wo_core_fixture,
)


@pytest.mark.anyio
async def test_work_order_register_filtering_sorting_and_display_enrichment(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Verify multi-status tab filters, priority/assignee filters, sorting, and enrichment."""
    fx = await _seed_wo_core_fixture(require_verification=False)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    # Create 3 Work Orders via the consumer (ASSIGNED by default since assigned to tech_id)
    for _ in range(3):
        env = _make_pm_command_envelope(
            fx,
            event_id=uuid4(),
            pm_occurrence_id=uuid4(),
            idempotency_key=f"s6-reg:{uuid4().hex}",
        )
        assert (
            await consumer.process_raw_message(
                json.dumps(env).encode("utf-8"),
                routing_key="pm.work_order.create.requested.v1",
            )
            == "ACK"
        )

    async with sf() as session:
        wos = list(
            (
                await session.execute(
                    select(WorkOrder).order_by(WorkOrder.work_order_number.asc())
                )
            )
            .scalars()
            .all()
        )
        assert len(wos) == 3
        wo1_id = str(wos[0].id)
        wo2_id = str(wos[1].id)
        wo3_id = str(wos[2].id)

    mgr_headers = {"Authorization": f"Bearer {fx['manager_token']}"}
    tech_headers = {"Authorization": f"Bearer {fx['tech_token']}"}

    client = real_db_client
    if True:
        # Transition wo2 -> IN_PROGRESS -> COMPLETED (auto CLOSED? No, complete -> COMPLETED)
        r = await client.post(
            f"/api/v1/work-orders/{wo2_id}/start",
            headers=tech_headers,
            json={},
        )
        assert r.status_code == 200, r.text
        r_ex = await client.get(
            f"/api/v1/work-orders/{wo2_id}/execution",
            headers=tech_headers,
        )
        assert r_ex.status_code == 200, r_ex.text
        rules = r_ex.json()["work_order"]["checklist"]["checkpoint_rules_snapshot"]
        r_save = await client.put(
            f"/api/v1/work-orders/{wo2_id}/execution/responses",
            headers=tech_headers,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": rule["checklist_template_version_id"],
                        "template_checkpoint_id": rule["template_checkpoint_id"],
                        "boolean_value": True if rule["response_type"] == "BOOLEAN" else None,
                        "numeric_value": 1 if rule["response_type"] == "NUMERIC" else None,
                        "text_value": "OK" if rule["response_type"] == "TEXT" else None,
                    }
                    for rule in rules
                ]
            },
        )
        assert r_save.status_code == 200, r_save.text
        for rule in rules:
            if rule.get("photo_evidence_policy") == "REQUIRED":
                r_ev = await client.post(
                    f"/api/v1/work-orders/{wo2_id}/execution/evidence",
                    headers=tech_headers,
                    data={
                        "checklist_template_version_id": rule["checklist_template_version_id"],
                        "template_checkpoint_id": rule["template_checkpoint_id"],
                        "evidence_type": "PHOTO",
                    },
                    files={
                        "file": (
                            "check.png",
                            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR",
                            "image/png",
                        )
                    },
                )
                assert r_ev.status_code == 201, r_ev.text
        r = await client.post(
            f"/api/v1/work-orders/{wo2_id}/completion",
            headers=tech_headers,
            json={"notes": "Done inspection"},
        )
        assert r.status_code == 200, r.text

        # Transition wo3 -> CANCELLED
        r = await client.post(
            f"/api/v1/work-orders/{wo3_id}/cancel",
            headers=mgr_headers,
            json={"reason": "Superseded in test"},
        )
        assert r.status_code == 200, r.text

        # 1. Active tab multi-status filter: OPEN,ASSIGNED,IN_PROGRESS,ON_HOLD -> only wo1
        res_active = await client.get(
            "/api/v1/work-orders",
            headers=mgr_headers,
            params=[
                ("statuses", "OPEN"),
                ("statuses", "ASSIGNED"),
                ("statuses", "IN_PROGRESS"),
                ("statuses", "ON_HOLD"),
            ],
        )
        assert res_active.status_code == 200, res_active.text
        active_data = res_active.json()
        assert active_data["total"] == 1
        assert active_data["items"][0]["id"] == wo1_id
        # Verify display enrichment fields
        assert active_data["items"][0]["asset_name"] == "Hydraulic Press 01"
        assert active_data["items"][0]["asset_code"] is not None
        assert active_data["items"][0]["assignee_name"] is not None

        # 2. Completed tab: COMPLETED,VERIFIED -> only wo2
        res_comp = await client.get(
            "/api/v1/work-orders",
            headers=mgr_headers,
            params=[("statuses", "COMPLETED"), ("statuses", "VERIFIED")],
        )
        assert res_comp.status_code == 200, res_comp.text
        assert [item["id"] for item in res_comp.json()["items"]] == [wo2_id]

        # 3. History tab: CLOSED,CANCELLED -> only wo3
        res_hist = await client.get(
            "/api/v1/work-orders",
            headers=mgr_headers,
            params=[("statuses", "CLOSED"), ("statuses", "CANCELLED")],
        )
        assert res_hist.status_code == 200, res_hist.text
        assert [item["id"] for item in res_hist.json()["items"]] == [wo3_id]

        # 4. Priority + assignee filter + asc sort
        res_sorted = await client.get(
            "/api/v1/work-orders",
            headers=mgr_headers,
            params={
                "priority": "MEDIUM",
                "assignee_user_id": str(fx["tech_id"]),
                "sort_by": "work_order_number",
                "sort_dir": "asc",
            },
        )
        assert res_sorted.status_code == 200, res_sorted.text
        nums = [item["work_order_number"] for item in res_sorted.json()["items"]]
        assert nums == sorted(nums)
        assert len(nums) == 3

        # 5. Detail endpoint actor_name enrichment on status_history
        res_detail = await client.get(
            f"/api/v1/work-orders/{wo2_id}",
            headers=mgr_headers,
        )
        assert res_detail.status_code == 200, res_detail.text
        detail = res_detail.json()
        assert detail["asset_name"] == "Hydraulic Press 01"
        assert any(h.get("actor_name") for h in detail["status_history"])

        # 6. Cross-organization isolation: other org manager sees 0 and gets 404 on detail
        other_mgr_headers = {"Authorization": f"Bearer {fx['other_org_mgr_token']}"}
        res_other_list = await client.get("/api/v1/work-orders", headers=other_mgr_headers)
        assert res_other_list.status_code == 200
        assert res_other_list.json()["total"] == 0

        res_other_detail = await client.get(
            f"/api/v1/work-orders/{wo1_id}",
            headers=other_mgr_headers,
        )
        assert res_other_detail.status_code == 404

    await engine.dispose()
