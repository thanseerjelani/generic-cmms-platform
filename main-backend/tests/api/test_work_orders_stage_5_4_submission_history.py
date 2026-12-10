"""Stage 5.4 — Core Work Order Submission History & Server-Side Assignee Type Filter Tests."""

from __future__ import annotations

import base64
import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.work_orders.enums import (
    WorkOrderAssigneeType,
    WorkOrderPriority,
    WorkOrderSourceType,
    WorkOrderStatus,
    WorkType,
)
from app.modules.work_orders.models import WorkOrder, WorkOrderAssignment, WorkOrderOrigin
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_work_orders_phase4 import (
    _create_location,
    _make_pm_command_envelope,
    _seed_wo_core_fixture,
)

_MINIMAL_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


@pytest.mark.anyio
async def test_stage_5_4_submission_history_api_filters_scope_and_counts(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Verify GET /work-orders/submissions, counts, filters, RBAC scope, and assignee_type."""
    fx = await _seed_wo_core_fixture(require_verification=False)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    mgr_headers = {"Authorization": f"Bearer {fx['manager_token']}"}
    sup_headers = {"Authorization": f"Bearer {fx['supervisor_token']}"}
    tech_headers = {"Authorization": f"Bearer {fx['tech_token']}"}
    other_tech_headers = {"Authorization": f"Bearer {fx['other_tech_token']}"}
    other_org_headers = {"Authorization": f"Bearer {fx['other_org_mgr_token']}"}

    # WO1: Direct-assigned to tech_id, submitted with explicit boolean_value=False + PNG evidence
    env1 = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s54-direct:{uuid4().hex}",
    )
    env1["payload"]["checkpoint_rules"][0]["is_required"] = True
    env1["payload"]["checkpoint_rules"][0]["photo_evidence_policy"] = "REQUIRED"
    assert (
        await consumer.process_raw_message(
            json.dumps(env1).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    # WO2: Team-assigned to fx["team_id"] (tech_id is active member), submitted
    env2 = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s54-team:{uuid4().hex}",
    )
    env2["payload"]["assignee_type"] = "TEAM"
    env2["payload"]["assignee_user_id"] = None
    env2["payload"]["assignee_team_id"] = str(fx["team_id"])
    env2["payload"]["checkpoint_rules"][0]["is_required"] = True
    env2["payload"]["checkpoint_rules"][0]["photo_evidence_policy"] = "DISABLED"
    assert (
        await consumer.process_raw_message(
            json.dumps(env2).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    # WO3: Direct-assigned to other_tech_id, submitted
    env3 = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s54-other:{uuid4().hex}",
    )
    env3["payload"]["assignee_user_id"] = str(fx["other_tech_id"])
    for rule in env3["payload"]["checkpoint_rules"]:
        rule["is_required"] = False
        rule["photo_evidence_policy"] = "DISABLED"
        rule["video_evidence_policy"] = "DISABLED"
        rule["document_evidence_policy"] = "DISABLED"
    assert (
        await consumer.process_raw_message(
            json.dumps(env3).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    async with sf() as session:
        origins = (await session.execute(select(WorkOrderOrigin))).scalars().all()
        wo_by_occ = {str(o.pm_occurrence_id): str(o.work_order_id) for o in origins}
    wo1_id = wo_by_occ[env1["payload"]["pm_occurrence_id"]]
    wo2_id = wo_by_occ[env2["payload"]["pm_occurrence_id"]]
    wo3_id = wo_by_occ[env3["payload"]["pm_occurrence_id"]]

    # Complete WO1 as tech_id (start -> save boolean_value=False -> upload photo -> submit)
    assert (
        await real_db_client.post(
            f"/api/v1/work-orders/{wo1_id}/start",
            headers=tech_headers,
            json={},
        )
    ).status_code == 200

    save_res1 = await real_db_client.put(
        f"/api/v1/work-orders/{wo1_id}/execution/responses",
        headers=tech_headers,
        json={
            "responses": [
                {
                    "checklist_template_version_id": str(fx["version_id"]),
                    "template_checkpoint_id": str(fx["cp1_id"]),
                    "boolean_value": False,
                    "remarks": "Observed minor vibration",
                }
            ]
        },
    )
    assert save_res1.status_code == 200

    upload_res = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/execution/evidence",
        headers=tech_headers,
        data={
            "checklist_template_version_id": str(fx["version_id"]),
            "template_checkpoint_id": str(fx["cp1_id"]),
            "evidence_type": "PHOTO",
        },
        files={"file": ("check.png", _MINIMAL_PNG, "image/png")},
    )
    assert upload_res.status_code == 201
    ev_id = upload_res.json()["id"]

    submit1 = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/execution/submit",
        headers=tech_headers,
        json={"notes": "WO1 submitted"},
    )
    assert submit1.status_code == 200
    assert submit1.json()["status"] == "COMPLETED"

    # Complete WO2 as tech_id via team membership
    assert (
        await real_db_client.post(
            f"/api/v1/work-orders/{wo2_id}/start",
            headers=tech_headers,
            json={},
        )
    ).status_code == 200
    assert (
        await real_db_client.put(
            f"/api/v1/work-orders/{wo2_id}/execution/responses",
            headers=tech_headers,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": str(fx["version_id"]),
                        "template_checkpoint_id": str(fx["cp1_id"]),
                        "boolean_value": True,
                    }
                ]
            },
        )
    ).status_code == 200
    assert (
        await real_db_client.post(
            f"/api/v1/work-orders/{wo2_id}/execution/submit",
            headers=tech_headers,
            json={},
        )
    ).status_code == 200

    # Complete WO3 as other_tech_id
    assert (
        await real_db_client.post(
            f"/api/v1/work-orders/{wo3_id}/start",
            headers=other_tech_headers,
            json={},
        )
    ).status_code == 200
    assert (
        await real_db_client.post(
            f"/api/v1/work-orders/{wo3_id}/execution/submit",
            headers=other_tech_headers,
            json={},
        )
    ).status_code == 200

    # Manual WO without checklist should NOT appear in Submission History
    async with sf() as session:
        manual_wo = WorkOrder(
            work_order_number=f"WO-MAN-{uuid4().hex[:6]}",
            organization_id=fx["org_id"],
            title="Manual no-checklist job",
            description="No checklist attached",
            work_type=WorkType.CORRECTIVE.value,
            priority=WorkOrderPriority.MEDIUM.value,
            source_type=WorkOrderSourceType.MANUAL.value,
            asset_id=fx["asset_id"],
            location_id=fx["loc_id"],
            status=WorkOrderStatus.IN_PROGRESS.value,
        )
        session.add(manual_wo)
        await session.flush()
        session.add(
            WorkOrderAssignment(
                work_order_id=manual_wo.id,
                organization_id=fx["org_id"],
                assignee_type=WorkOrderAssigneeType.USER.value,
                user_id=fx["tech_id"],
                is_active=True,
            )
        )
        await session.commit()
        manual_wo_id = str(manual_wo.id)

    assert (
        await real_db_client.post(
            f"/api/v1/work-orders/{manual_wo_id}/complete",
            headers=tech_headers,
            json={},
        )
    ).status_code == 200

    # 1. Technician sees only their Direct (WO1) + Team (WO2) submissions, not WO3 or manual_wo
    tech_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        headers=tech_headers,
    )
    assert tech_subs.status_code == 200
    tech_data = tech_subs.json()
    assert tech_data["total"] == 2
    assert {item["work_order_id"] for item in tech_data["items"]} == {wo1_id, wo2_id}

    wo1_row = next(i for i in tech_data["items"] if i["work_order_id"] == wo1_id)
    assert wo1_row["checklist_count"] == 1
    assert wo1_row["checkpoint_count"] == 1
    assert wo1_row["required_checkpoints"] == 1
    assert wo1_row["required_answered"] == 1
    assert wo1_row["evidence_count"] == 1
    assert wo1_row["assignee_type"] == "USER"
    assert wo1_row["submitted_by_user_id"] == str(fx["tech_id"])

    # 2. Manager sees all 3 checklist submissions (still excluding manual_wo)
    mgr_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        headers=mgr_headers,
    )
    assert mgr_subs.status_code == 200
    assert mgr_subs.json()["total"] == 3

    # 3. Server-side filters on /submissions
    team_only_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"assignee_type": "TEAM", "assignee_team_id": str(fx["team_id"])},
        headers=mgr_headers,
    )
    assert team_only_subs.status_code == 200
    assert team_only_subs.json()["total"] == 1
    assert team_only_subs.json()["items"][0]["work_order_id"] == wo2_id

    by_other_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"submitted_by_user_id": str(fx["other_tech_id"])},
        headers=mgr_headers,
    )
    assert by_other_subs.status_code == 200
    assert by_other_subs.json()["total"] == 1
    assert by_other_subs.json()["items"][0]["work_order_id"] == wo3_id

    by_checklist_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"checklist_template_id": str(fx["template_id"])},
        headers=mgr_headers,
    )
    assert by_checklist_subs.status_code == 200
    assert by_checklist_subs.json()["total"] == 3

    now = datetime.now(timezone.utc)
    future_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"submitted_from": (now + timedelta(days=1)).isoformat()},
        headers=mgr_headers,
    )
    assert future_subs.status_code == 200
    assert future_subs.json()["total"] == 0

    paged_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"page": 1, "page_size": 1},
        headers=mgr_headers,
    )
    assert paged_subs.status_code == 200
    assert paged_subs.json()["total"] == 3
    assert len(paged_subs.json()["items"]) == 1

    # 4. Cross-org isolation on /submissions and evidence download
    other_org_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        headers=other_org_headers,
    )
    assert other_org_subs.status_code == 200
    assert other_org_subs.json()["total"] == 0

    cross_org_dl = await real_db_client.get(
        f"/api/v1/work-orders/{wo1_id}/execution/evidence/{ev_id}/download",
        headers=other_org_headers,
    )
    assert cross_org_dl.status_code == 404

    # 5. Server-side assignee_type filter on GET /work-orders with pagination
    wo_team_res = await real_db_client.get(
        "/api/v1/work-orders",
        params={"assignee_type": "TEAM", "page": 1, "page_size": 1},
        headers=tech_headers,
    )
    assert wo_team_res.status_code == 200
    assert wo_team_res.json()["total"] == 1
    assert len(wo_team_res.json()["items"]) == 1
    assert wo_team_res.json()["items"][0]["id"] == wo2_id

    wo_user_res = await real_db_client.get(
        "/api/v1/work-orders",
        params={"assignee_type": "USER", "page": 1, "page_size": 1},
        headers=mgr_headers,
    )
    assert wo_user_res.status_code == 200
    assert wo_user_res.json()["total"] == 3  # WO1 + WO3 + manual_wo
    assert len(wo_user_res.json()["items"]) == 1

    # 6. Additional Submission History filters: search, asset_id, status=CLOSED, submitted_to
    # Close WO1 and confirm no duplicate submission row is created
    close_res = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/close",
        headers=mgr_headers,
        json={"notes": "Closed after review"},
    )
    assert close_res.status_code == 200
    assert close_res.json()["status"] == "CLOSED"

    wo1_num = wo1_row["work_order_number"]
    by_search = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"search": wo1_num, "asset_id": str(fx["asset_id"]), "status": "CLOSED"},
        headers=mgr_headers,
    )
    assert by_search.status_code == 200
    assert by_search.json()["total"] == 1
    assert by_search.json()["items"][0]["work_order_id"] == wo1_id

    past_subs = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"submitted_to": (now - timedelta(days=1)).isoformat()},
        headers=mgr_headers,
    )
    assert past_subs.status_code == 200
    assert past_subs.json()["total"] == 0

    # 7. Spoofing submitted_by_user_id cannot broaden Technician personal history
    spoofed = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        params={"submitted_by_user_id": str(fx["other_tech_id"])},
        headers=tech_headers,
    )
    assert spoofed.status_code == 200
    assert {i["work_order_id"] for i in spoofed.json()["items"]} == {wo1_id, wo2_id}

    # Non-member cannot read Team WO execution
    assert (
        await real_db_client.get(
            f"/api/v1/work-orders/{wo2_id}/execution",
            headers=other_tech_headers,
        )
    ).status_code == 404

    # 8. Unassigned Supervisor: can read scoped submissions, denied write (403),
    # and restricted by location_scope
    sup_subs = await real_db_client.get("/api/v1/work-orders/submissions", headers=sup_headers)
    assert sup_subs.status_code == 200
    assert sup_subs.json()["total"] == 3

    sup_write = await real_db_client.put(
        f"/api/v1/work-orders/{wo2_id}/execution/responses",
        headers=sup_headers,
        json={
            "responses": [
                {
                    "checklist_template_version_id": str(fx["version_id"]),
                    "template_checkpoint_id": str(fx["cp1_id"]),
                    "boolean_value": False,
                }
            ]
        },
    )
    assert sup_write.status_code == 403

    # Restrict Supervisor to a different location -> 0 submissions visible
    other_loc_id = await _create_location("Other Building", "AREA", tz="Asia/Kolkata")
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.user_location_scopes (user_id, location_id)
                VALUES (:uid, :lid)
                """
            ),
            {"uid": fx["supervisor_id"], "lid": other_loc_id},
        )
        await session.commit()

    sup_scoped_out = await real_db_client.get(
        "/api/v1/work-orders/submissions", headers=sup_headers
    )
    assert sup_scoped_out.status_code == 200
    assert sup_scoped_out.json()["total"] == 0

    # 9. Inactive team member:
    # - retains read-only access to their own historical submitted WO (wo2_id)
    # - cannot mutate wo2_id
    # - loses access to active unsubmitted Team WOs
    env_active_team = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=uuid4(),
        idempotency_key=f"s54-active-team:{uuid4().hex}",
    )
    env_active_team["payload"]["assignee_type"] = "TEAM"
    env_active_team["payload"]["assignee_user_id"] = None
    env_active_team["payload"]["assignee_team_id"] = str(fx["team_id"])
    assert (
        await consumer.process_raw_message(
            json.dumps(env_active_team).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )
    async with sf() as session:
        active_team_wo_id = str(
            (
                await session.execute(
                    select(WorkOrderOrigin.work_order_id).where(
                        WorkOrderOrigin.pm_occurrence_id
                        == env_active_team["payload"]["pm_occurrence_id"]
                    )
                )
            ).scalar_one()
        )
        await session.execute(
            text("UPDATE core.teams SET status = 'INACTIVE' WHERE id = :tid"),
            {"tid": fx["team_id"]},
        )
        await session.commit()

    tech_after_inactive = await real_db_client.get(
        "/api/v1/work-orders/submissions",
        headers=tech_headers,
    )
    assert tech_after_inactive.status_code == 200
    assert {i["work_order_id"] for i in tech_after_inactive.json()["items"]} == {wo1_id, wo2_id}

    # Historical read-only access to own submitted Team WO preserved (200),
    # mutation denied (404 IDOR-safe)
    assert (
        await real_db_client.get(
            f"/api/v1/work-orders/{wo2_id}/execution",
            headers=tech_headers,
        )
    ).status_code == 200
    assert (
        await real_db_client.put(
            f"/api/v1/work-orders/{wo2_id}/execution/responses",
            headers=tech_headers,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": str(fx["version_id"]),
                        "template_checkpoint_id": str(fx["cp1_id"]),
                        "boolean_value": False,
                    }
                ]
            },
        )
    ).status_code == 404

    # Active unsubmitted Team WO is now inaccessible (404)
    assert (
        await real_db_client.get(
            f"/api/v1/work-orders/{active_team_wo_id}/execution",
            headers=tech_headers,
        )
    ).status_code == 404

    await engine.dispose()
