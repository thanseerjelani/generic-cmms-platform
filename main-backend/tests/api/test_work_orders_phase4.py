"""Phase 4 Core Work Order & PM Integration Tests.

Runs exclusively against the isolated ``cmms_test`` PostgreSQL database.
Covers:
1. Core migration 0034 round-trip (0034 -> 0033 -> 0034) and metadata parity.
2. Concurrency-safe WO-000001 numbering and PM Work Order creation from
   ``pm.work_order.create.requested.v1`` via ``CoreWorkOrderCommandConsumer``.
3. Idempotent repeated & concurrent command delivery + inbox SHA-256 mismatch -> DLQ.
4. Live Core validation rejections staging ``work_order.pm_generation_rejected.v1``.
5. Independent ``require_work_order_verification`` policy (VERIFIED vs CLOSED milestone,
   distinct from ``require_work_order_approval``, snapshotted immutably at WO creation).
6. Full Work Order lifecycle HTTP APIs, cancellation event, and internal PM lookup.
7. RBAC, IDOR, and verification that Phase 4 PM action permissions never expand visibility.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic import autogenerate, command
from alembic.config import Config
from alembic.migration import MigrationContext
from httpx import AsyncClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.database.base import Base
from app.events.inbox import CoreInboxEvent
from app.events.models import OutboxEvent
from app.main import create_app
from app.modules.work_orders.models import WorkOrder
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_pm_internal_and_permissions_phase2 import (
    INTERNAL_KEY,
    _create_asset,
    _create_custom_role_user,
    _create_location,
    _create_org,
    _create_user,
)


async def _seed_wo_core_fixture(
    *,
    require_verification: bool = False,
    require_approval: bool = False,
) -> dict[str, Any]:
    """Seed org, settings, locations, users, team, asset, and published checklist version."""
    settings = get_settings()
    org_id = await _create_org("Phase4 Plant Org", "Asia/Kolkata")
    other_org_id = await _create_org("Phase4 Other Org", "UTC")

    manager_id, manager_token = await _create_user(
        f"mgr-{uuid4().hex[:6]}@p4.test", org_id, "MANAGER"
    )
    supervisor_id, supervisor_token = await _create_user(
        f"sup-{uuid4().hex[:6]}@p4.test", org_id, "SUPERVISOR"
    )
    tech_id, tech_token = await _create_user(
        f"tech-{uuid4().hex[:6]}@p4.test", org_id, "TECHNICIAN"
    )
    other_tech_id, other_tech_token = await _create_user(
        f"tech2-{uuid4().hex[:6]}@p4.test", org_id, "TECHNICIAN"
    )
    other_org_mgr_id, other_org_mgr_token = await _create_user(
        f"other-mgr-{uuid4().hex[:6]}@p4.test", other_org_id, "MANAGER"
    )

    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    loc_id = await _create_location("Bay Alpha", "AREA", tz="Asia/Kolkata")
    asset_id = await _create_asset(org_id, "Hydraulic Press 01", location_id=loc_id)
    team_id = uuid4()
    empty_team_id = uuid4()
    template_id = uuid4()
    version_id = uuid4()
    group_id = uuid4()
    cp1_id = uuid4()
    cp2_id = uuid4()

    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.organization_settings (
                    organization_id, require_work_order_approval,
                    require_work_order_verification, updated_at
                ) VALUES (:org_id, :req_app, :req_ver, now())
                ON CONFLICT (organization_id) DO UPDATE SET
                    require_work_order_approval = EXCLUDED.require_work_order_approval,
                    require_work_order_verification = EXCLUDED.require_work_order_verification;
                """
            ),
            {
                "org_id": org_id,
                "req_app": require_approval,
                "req_ver": require_verification,
            },
        )
        await session.execute(
            text(
                """
                INSERT INTO core.teams (
                    id, organization_id, team_code, name, status, created_at, updated_at
                )
                VALUES (:tid, :org_id, :tcode, 'Hydraulics Team', 'ACTIVE', now(), now()),
                       (:etid, :org_id, :etcode, 'Empty Team', 'ACTIVE', now(), now());
                """
            ),
            {
                "tid": team_id,
                "etid": empty_team_id,
                "tcode": f"TM-{uuid4().hex[:6].upper()}",
                "etcode": f"TM-{uuid4().hex[:6].upper()}",
                "org_id": org_id,
            },
        )
        await session.execute(
            text(
                """
                INSERT INTO core.team_memberships (team_id, user_id)
                VALUES (:tid, :uid);
                """
            ),
            {"tid": team_id, "uid": tech_id},
        )
        group_catalog_id = (
            await session.execute(
                text("SELECT id FROM core.checklist_group_catalog ORDER BY display_order LIMIT 1;")
            )
        ).scalar_one()

        await session.execute(
            text(
                """
                INSERT INTO core.checklist_templates (
                    id, organization_id, template_code, name, is_active, created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, 'Hydraulic Press PM Template', TRUE, now(), now()
                );
                """
            ),
            {
                "id": template_id,
                "org_id": org_id,
                "code": f"CHK-{uuid4().hex[:6].upper()}",
            },
        )
        await session.execute(
            text(
                """
                INSERT INTO core.checklist_template_versions (
                    id, template_id, version_number, state, title_snapshot, content_hash,
                    published_at, created_at, updated_at
                ) VALUES (
                    :id, :tid, 1, 'PUBLISHED', 'Hydraulic Press PM Template', 'hash-p4-v1',
                    now(), now(), now()
                );
                """
            ),
            {"id": version_id, "tid": template_id},
        )
        await session.execute(
            text(
                """
                UPDATE core.checklist_templates
                SET current_published_version_id = :vid
                WHERE id = :tid;
                """
            ),
            {"vid": version_id, "tid": template_id},
        )
        await session.execute(
            text(
                """
                INSERT INTO core.checklist_template_groups (
                    id, template_version_id, group_catalog_id, group_name_snapshot,
                    display_order, created_at, updated_at
                ) VALUES (
                    :gid, :vid, :gcid, 'Lubrication & Greasing', 1, now(), now()
                );
                """
            ),
            {"gid": group_id, "vid": version_id, "gcid": group_catalog_id},
        )
        await session.execute(
            text(
                """
                INSERT INTO core.checklist_template_checkpoints (
                    id, template_group_id, code, prompt_snapshot, response_type,
                    is_required, display_order, created_at, updated_at
                ) VALUES
                    (
                        :cp1, :gid, 'CHK-001', 'Check hydraulic oil level',
                        'BOOLEAN', TRUE, 1, now(), now()
                    ),
                    (
                        :cp2, :gid, 'CHK-002', 'Record line pressure',
                        'NUMERIC', TRUE, 2, now(), now()
                    );
                """
            ),
            {"cp1": cp1_id, "cp2": cp2_id, "gid": group_id},
        )
        await session.commit()

    await engine.dispose()
    return {
        "org_id": org_id,
        "other_org_id": other_org_id,
        "manager_id": manager_id,
        "manager_token": manager_token,
        "supervisor_id": supervisor_id,
        "supervisor_token": supervisor_token,
        "tech_id": tech_id,
        "tech_token": tech_token,
        "other_tech_id": other_tech_id,
        "other_tech_token": other_tech_token,
        "other_org_mgr_id": other_org_mgr_id,
        "other_org_mgr_token": other_org_mgr_token,
        "loc_id": loc_id,
        "asset_id": asset_id,
        "team_id": team_id,
        "empty_team_id": empty_team_id,
        "template_id": template_id,
        "version_id": version_id,
        "group_id": group_id,
        "cp1_id": cp1_id,
        "cp2_id": cp2_id,
    }


def _make_pm_command_envelope(
    fx: dict[str, Any],
    *,
    event_id: UUID | None = None,
    pm_occurrence_id: UUID | None = None,
    idempotency_key: str | None = None,
    assignee_type: str = "USER",
    assignee_user_id: UUID | None = None,
    assignee_team_id: UUID | None = None,
    asset_id: UUID | None = None,
    template_version_id: UUID | None = None,
    checkpoint_id: UUID | None = None,
) -> dict[str, Any]:
    occ_id = pm_occurrence_id or uuid4()
    sched_id = uuid4()
    batch_id = uuid4()
    due_at = datetime.now(timezone.utc) + timedelta(days=1)
    user_id = (
        assignee_user_id
        if assignee_type == "USER" and assignee_user_id is not None
        else (fx["tech_id"] if assignee_type == "USER" else None)
    )
    team_id = assignee_team_id if assignee_type == "TEAM" else None

    return {
        "event_id": str(event_id or uuid4()),
        "event_type": "pm.work_order.create.requested.v1",
        "event_version": 1,
        "occurred_at": datetime.now(timezone.utc).isoformat(),
        "producer": "pm-scheduler",
        "aggregate_type": "pm_occurrence",
        "aggregate_id": str(occ_id),
        "organization_id": str(fx["org_id"]),
        "correlation_id": f"corr-{occ_id.hex[:8]}",
        "payload": {
            "organization_id": str(fx["org_id"]),
            "pm_occurrence_id": str(occ_id),
            "pm_occurrence_code": "PMO-000001",
            "pm_schedule_id": str(sched_id),
            "pm_schedule_code": "PMS-000001",
            "pm_assignment_batch_id": str(batch_id),
            "pm_assignment_batch_code": "PMB-000001",
            "idempotency_key": idempotency_key or f"pm:{sched_id}:occ:{occ_id}",
            "work_type": "PM",
            "source_type": "PM_OCCURRENCE",
            "priority": "MEDIUM",
            "asset_id": str(asset_id or fx["asset_id"]),
            "asset_code_snapshot": "AST-001",
            "asset_name_snapshot": "Hydraulic Press 01",
            "location_id_snapshot": str(fx["loc_id"]),
            "assignee_type": assignee_type,
            "assignee_user_id": str(user_id) if user_id else None,
            "assignee_team_id": str(team_id) if team_id else None,
            "assignee_name_snapshot": "Assigned Tech",
            "checklist_template_id": str(fx["template_id"]),
            "checklist_template_version_id": str(template_version_id or fx["version_id"]),
            "checklist_template_code_snapshot": "CHK-000001",
            "checklist_template_name_snapshot": "Hydraulic Press PM Template",
            "checklist_version_number_snapshot": 1,
            "due_at": due_at.isoformat(),
            "scheduled_start_at": due_at.isoformat(),
            "timezone_snapshot": "Asia/Kolkata",
            "trigger_reason": "SCHEDULED",
            "checkpoint_rules": [
                {
                    "occurrence_checkpoint_rule_id": str(uuid4()),
                    "schedule_checkpoint_rule_id": str(uuid4()),
                    "template_group_id": str(fx["group_id"]),
                    "template_checkpoint_id": str(checkpoint_id or fx["cp1_id"]),
                    "checkpoint_code": "CHK-001",
                    "group_name": "Lubrication & Greasing",
                    "prompt": "Check hydraulic oil level",
                    "response_type": "BOOLEAN",
                    "is_required": True,
                    "instructions": "Inspect sight glass",
                    "unit": None,
                    "expected_value": "true",
                    "display_order": 1,
                    "frequency_type": "TIME_BASED",
                    "interval_value": 7,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "REQUIRED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "OPTIONAL",
                    "rule_due_at": due_at.isoformat(),
                }
            ],
            "schedule_config_snapshot": {"first_due_mode": "INTERVAL_AFTER_EFFECTIVE"},
        },
    }


@pytest.mark.anyio
async def test_pm_command_consumer_creates_wo_idempotently_and_handles_dlq(
    clean_db: None,
) -> None:
    """Verify PM WO creation, provenance, priority=MEDIUM, inbox dedupe, concurrency & DLQ."""
    fx = await _seed_wo_core_fixture(require_verification=False)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    event_id = uuid4()
    occ_id = uuid4()
    idem_key = f"pm:occ:{occ_id}"
    env = _make_pm_command_envelope(
        fx,
        event_id=event_id,
        pm_occurrence_id=occ_id,
        idempotency_key=idem_key,
    )
    raw_body = json.dumps(env).encode("utf-8")

    # 1. First delivery creates exactly 1 PM Work Order + inbox + outbox work_order.pm_created.v1
    disp1 = await consumer.process_raw_message(
        raw_body, routing_key="pm.work_order.create.requested.v1"
    )
    assert disp1 == "ACK"

    async with sf() as session:
        wos = list((await session.execute(select(WorkOrder))).scalars().all())
        assert len(wos) == 1
        wo = wos[0]
        assert wo.work_order_number.startswith("WO-")
        assert wo.work_type == "PM"
        assert wo.priority == "MEDIUM"
        assert wo.source_type == "PM_OCCURRENCE"
        assert wo.status == "ASSIGNED"
        assert wo.requires_verification is False

        inbox_rows = list((await session.execute(select(CoreInboxEvent))).scalars().all())
        assert len(inbox_rows) == 1
        assert inbox_rows[0].event_id == event_id
        assert inbox_rows[0].status == "PROCESSED"

        outbox_rows = list((await session.execute(select(OutboxEvent))).scalars().all())
        created_events = [e for e in outbox_rows if e.event_type == "work_order.pm_created.v1"]
        assert len(created_events) == 1
        assert created_events[0].payload["work_order_id"] == str(wo.id)
        assert created_events[0].payload["pm_occurrence_id"] == str(occ_id)

    # 2. Exact duplicate event_id -> harmless inbox ACK (no second WO, no extra outbox)
    disp2 = await consumer.process_raw_message(
        raw_body, routing_key="pm.work_order.create.requested.v1"
    )
    assert disp2 == "ACK"

    # 3. Duplicate event_id with tampered payload -> DLQ (fingerprint mismatch)
    tampered = json.loads(raw_body.decode("utf-8"))
    tampered["payload"]["pm_occurrence_code"] = "PMO-TAMPERED"
    disp_tampered = await consumer.process_raw_message(
        json.dumps(tampered).encode("utf-8"),
        routing_key="pm.work_order.create.requested.v1",
    )
    assert disp_tampered == "DLQ"

    # 4. Malformed JSON -> DLQ
    assert await consumer.process_raw_message(b"{invalid-json") == "DLQ"

    # 5. Retry with NEW event_id for SAME pm_occurrence_id -> still 1 WO, re-emits confirmation
    retry_env = _make_pm_command_envelope(
        fx,
        event_id=uuid4(),
        pm_occurrence_id=occ_id,
        idempotency_key=idem_key,
    )
    disp_retry = await consumer.process_raw_message(
        json.dumps(retry_env).encode("utf-8"),
        routing_key="pm.work_order.create.requested.v1",
    )
    assert disp_retry == "ACK"

    # 6. Concurrent delivery race for a brand-new occurrence -> strictly 1 Work Order created
    race_occ_id = uuid4()
    race_idem = f"pm:race:{race_occ_id}"
    race_bodies = [
        json.dumps(
            _make_pm_command_envelope(
                fx,
                event_id=uuid4(),
                pm_occurrence_id=race_occ_id,
                idempotency_key=race_idem,
            )
        ).encode("utf-8")
        for _ in range(4)
    ]
    race_results = await asyncio.gather(
        *[
            consumer.process_raw_message(
                b, routing_key="pm.work_order.create.requested.v1"
            )
            for b in race_bodies
        ]
    )
    assert all(r == "ACK" for r in race_results)

    async with sf() as session:
        wos = list((await session.execute(select(WorkOrder))).scalars().all())
        assert len(wos) == 2  # 1 from occ_id + 1 from race_occ_id
        assert len({w.work_order_number for w in wos}) == 2

    await engine.dispose()


@pytest.mark.anyio
async def test_pm_command_consumer_live_validation_rejections_stage_rejected_event(
    clean_db: None,
) -> None:
    """Invalid live Core entities (empty team, unknown checkpoint, archived asset) -> rejected."""
    fx = await _seed_wo_core_fixture()
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    # Case 1: Team with zero active members
    env_empty_team = _make_pm_command_envelope(
        fx,
        assignee_type="TEAM",
        assignee_team_id=fx["empty_team_id"],
    )
    assert (
        await consumer.process_raw_message(
            json.dumps(env_empty_team).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    # Case 2: Checkpoint not belonging to pinned published template version
    env_bad_cp = _make_pm_command_envelope(fx, checkpoint_id=uuid4())
    assert (
        await consumer.process_raw_message(
            json.dumps(env_bad_cp).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    # Case 3: Archived asset
    async with sf() as session:
        await session.execute(
            text("UPDATE core.assets SET archived_at = now() WHERE id = :aid;"),
            {"aid": fx["asset_id"]},
        )
        await session.commit()
    env_archived_asset = _make_pm_command_envelope(fx)
    assert (
        await consumer.process_raw_message(
            json.dumps(env_archived_asset).encode("utf-8"),
            routing_key="pm.work_order.create.requested.v1",
        )
        == "ACK"
    )

    async with sf() as session:
        assert len((await session.execute(select(WorkOrder))).scalars().all()) == 0
        outbox = list((await session.execute(select(OutboxEvent))).scalars().all())
        rej_events = [
            e for e in outbox if e.event_type == "work_order.pm_generation_rejected.v1"
        ]
        assert len(rej_events) == 3
        error_codes = {e.payload["error_code"] for e in rej_events}
        assert error_codes == {
            "ASSIGNEE_TEAM_EMPTY",
            "CHECKPOINT_NOT_IN_TEMPLATE_VERSION",
            "ASSET_ARCHIVED",
        }
        inbox_rows = list((await session.execute(select(CoreInboxEvent))).scalars().all())
        assert all(r.status == "REJECTED" for r in inbox_rows)

    await engine.dispose()


@pytest.mark.anyio
async def test_work_order_lifecycle_verification_policy_and_internal_lookup(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Verify independent require_work_order_verification (VERIFIED vs CLOSED) & cancel events."""
    fx = await _seed_wo_core_fixture(require_verification=False, require_approval=True)
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    # ── WO #1: requires_verification=FALSE, requires_approval=TRUE ────────────
    occ1_id = uuid4()
    env1 = _make_pm_command_envelope(fx, pm_occurrence_id=occ1_id)
    assert await consumer.process_raw_message(json.dumps(env1).encode("utf-8")) == "ACK"

    mgr_hdr = {"Authorization": f"Bearer {fx['manager_token']}"}
    sup_hdr = {"Authorization": f"Bearer {fx['supervisor_token']}"}
    tech_hdr = {"Authorization": f"Bearer {fx['tech_token']}"}
    other_tech_hdr = {"Authorization": f"Bearer {fx['other_tech_token']}"}
    other_org_hdr = {"Authorization": f"Bearer {fx['other_org_mgr_token']}"}

    list_res = await real_db_client.get("/api/v1/work-orders", headers=mgr_hdr)
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 1
    wo1_id = list_res.json()["items"][0]["id"]
    assert list_res.json()["items"][0]["requires_verification"] is False
    assert list_res.json()["items"][0]["requires_approval"] is True

    # IDOR checks: unassigned tech & other org get 404 on detail
    r_other_tech = await real_db_client.get(
        f"/api/v1/work-orders/{wo1_id}", headers=other_tech_hdr
    )
    assert r_other_tech.status_code == 404
    r_other_org = await real_db_client.get(
        f"/api/v1/work-orders/{wo1_id}", headers=other_org_hdr
    )
    assert r_other_org.status_code == 404
    r_other_list = await real_db_client.get("/api/v1/work-orders", headers=other_tech_hdr)
    assert r_other_list.json()["total"] == 0

    # Start blocked until approved when requires_approval=TRUE
    r_start_unapp = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/start", headers=tech_hdr
    )
    assert r_start_unapp.status_code == 409
    r_approve = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/approve", headers=mgr_hdr
    )
    assert r_approve.status_code == 200
    r_start = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/start", headers=tech_hdr
    )
    assert r_start.status_code == 200
    assert (
        await real_db_client.post(
            f"/api/v1/work-orders/{wo1_id}/hold",
            headers=tech_hdr,
            json={"reason": "Waiting for lubricant"},
        )
    ).status_code == 200
    r_resume = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/resume", headers=tech_hdr
    )
    assert r_resume.status_code == 200
    r_ex1 = await real_db_client.get(
        f"/api/v1/work-orders/{wo1_id}/execution", headers=tech_hdr
    )
    assert r_ex1.status_code == 200
    assert (
        await real_db_client.put(
            f"/api/v1/work-orders/{wo1_id}/execution/responses",
            headers=tech_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": rule["checklist_template_version_id"],
                        "template_checkpoint_id": rule["template_checkpoint_id"],
                        "boolean_value": True if rule["response_type"] == "BOOLEAN" else None,
                        "numeric_value": 1 if rule["response_type"] == "NUMERIC" else None,
                        "text_value": "OK" if rule["response_type"] == "TEXT" else None,
                    }
                    for rule in r_ex1.json()["work_order"]["checklist"][
                        "checkpoint_rules_snapshot"
                    ]
                ]
            },
        )
    ).status_code == 200
    for rule in r_ex1.json()["work_order"]["checklist"]["checkpoint_rules_snapshot"]:
        if rule.get("photo_evidence_policy") == "REQUIRED":
            assert (
                await real_db_client.post(
                    f"/api/v1/work-orders/{wo1_id}/execution/evidence",
                    headers=tech_hdr,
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
            ).status_code == 201
    comp_res = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/completion",
        headers=tech_hdr,
        json={"notes": "All checks done"},
    )
    assert comp_res.status_code == 200
    assert comp_res.json()["status"] == "COMPLETED"

    # Manager lacks work_orders.verify (403); Supervisor gets 409 when verification=FALSE
    assert (
        await real_db_client.post(f"/api/v1/work-orders/{wo1_id}/verification", headers=mgr_hdr)
    ).status_code == 403
    assert (
        await real_db_client.post(f"/api/v1/work-orders/{wo1_id}/verification", headers=sup_hdr)
    ).status_code == 409

    # Toggle org setting to TRUE now — WO #1 MUST keep snapshotted requires_verification=FALSE!
    async with sf() as session:
        await session.execute(
            text(
                "UPDATE core.organization_settings SET require_work_order_verification = TRUE "
                "WHERE organization_id = :org_id;"
            ),
            {"org_id": fx["org_id"]},
        )
        await session.commit()

    close_res = await real_db_client.post(
        f"/api/v1/work-orders/{wo1_id}/close",
        headers=mgr_hdr,
        json={"notes": "Closed cleanly"},
    )
    assert close_res.status_code == 200
    assert close_res.json()["status"] == "CLOSED"

    # Internal lookup reports CLOSED qualifying milestone
    lookup1 = await real_db_client.post(
        "/internal/work-orders/pm-lookup",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
        json={"organization_id": str(fx["org_id"]), "pm_occurrence_id": str(occ1_id)},
    )
    assert lookup1.status_code == 200
    assert lookup1.json()["found"] is True
    assert lookup1.json()["qualifying_milestone_reached"] == "CLOSED"

    # ── WO #2: requires_verification=TRUE (snapshotted from updated org setting) ─
    occ2_id = uuid4()
    env2 = _make_pm_command_envelope(fx, pm_occurrence_id=occ2_id)
    assert await consumer.process_raw_message(json.dumps(env2).encode("utf-8")) == "ACK"
    detail_list = (
        await real_db_client.get(
            "/api/v1/work-orders",
            params={"pm_occurrence_id": str(occ2_id)},
            headers=mgr_hdr,
        )
    ).json()
    wo2_id = detail_list["items"][0]["id"]
    assert detail_list["items"][0]["requires_verification"] is True

    r_app2 = await real_db_client.post(
        f"/api/v1/work-orders/{wo2_id}/approve", headers=mgr_hdr
    )
    assert r_app2.status_code == 200
    r_start2 = await real_db_client.post(
        f"/api/v1/work-orders/{wo2_id}/start", headers=tech_hdr
    )
    assert r_start2.status_code == 200
    r_ex2 = await real_db_client.get(
        f"/api/v1/work-orders/{wo2_id}/execution", headers=tech_hdr
    )
    assert r_ex2.status_code == 200
    assert (
        await real_db_client.put(
            f"/api/v1/work-orders/{wo2_id}/execution/responses",
            headers=tech_hdr,
            json={
                "responses": [
                    {
                        "checklist_template_version_id": rule["checklist_template_version_id"],
                        "template_checkpoint_id": rule["template_checkpoint_id"],
                        "boolean_value": True if rule["response_type"] == "BOOLEAN" else None,
                        "numeric_value": 1 if rule["response_type"] == "NUMERIC" else None,
                        "text_value": "OK" if rule["response_type"] == "TEXT" else None,
                    }
                    for rule in r_ex2.json()["work_order"]["checklist"][
                        "checkpoint_rules_snapshot"
                    ]
                ]
            },
        )
    ).status_code == 200
    for rule in r_ex2.json()["work_order"]["checklist"]["checkpoint_rules_snapshot"]:
        if rule.get("photo_evidence_policy") == "REQUIRED":
            assert (
                await real_db_client.post(
                    f"/api/v1/work-orders/{wo2_id}/execution/evidence",
                    headers=tech_hdr,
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
            ).status_code == 201
    r_comp2 = await real_db_client.post(
        f"/api/v1/work-orders/{wo2_id}/completion", headers=tech_hdr
    )
    assert r_comp2.status_code == 200
    # Close directly from COMPLETED MUST fail when requires_verification=TRUE
    r_close_early = await real_db_client.post(
        f"/api/v1/work-orders/{wo2_id}/close", headers=mgr_hdr
    )
    assert r_close_early.status_code == 409
    # Verify succeeds (SUPERVISOR holds work_orders.verify) and emits work_order.pm_verified.v1
    ver_res = await real_db_client.post(
        f"/api/v1/work-orders/{wo2_id}/verification",
        headers=sup_hdr,
        json={"notes": "Supervisor verified"},
    )
    assert ver_res.status_code == 200
    assert ver_res.json()["status"] == "VERIFIED"
    # Subsequent close succeeds WITHOUT emitting duplicate work_order.pm_closed.v1
    r_close2 = await real_db_client.post(
        f"/api/v1/work-orders/{wo2_id}/close", headers=mgr_hdr
    )
    assert r_close2.status_code == 200

    # ── WO #3: Cancellation emits work_order.pm_cancelled.v1 ──────────────────
    occ3_id = uuid4()
    env3 = _make_pm_command_envelope(fx, pm_occurrence_id=occ3_id)
    assert await consumer.process_raw_message(json.dumps(env3).encode("utf-8")) == "ACK"
    wo3_id = (
        await real_db_client.get(
            "/api/v1/work-orders",
            params={"pm_occurrence_id": str(occ3_id)},
            headers=mgr_hdr,
        )
    ).json()["items"][0]["id"]
    cancel_res = await real_db_client.post(
        f"/api/v1/work-orders/{wo3_id}/cancel",
        headers=mgr_hdr,
        json={"reason": "Machine line shutdown"},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "CANCELLED"

    async with sf() as session:
        events = list(
            (await session.execute(select(OutboxEvent).order_by(OutboxEvent.created_at.asc())))
            .scalars()
            .all()
        )
        types_by_wo: dict[str, list[str]] = {}
        for ev in events:
            types_by_wo.setdefault(ev.aggregate_id, []).append(ev.event_type)
        assert [t for t in types_by_wo[wo1_id] if t.startswith("work_order.pm_")] == [
            "work_order.pm_created.v1",
            "work_order.pm_closed.v1",
        ]
        assert {
            "work_order.assigned.v1",
            "work_order.approved.v1",
            "work_order.started.v1",
            "work_order.held.v1",
            "work_order.resumed.v1",
            "work_order.completed.v1",
            "work_order.closed.v1",
        }.issubset(set(types_by_wo[wo1_id]))
        assert [t for t in types_by_wo[wo2_id] if t.startswith("work_order.pm_")] == [
            "work_order.pm_created.v1",
            "work_order.pm_verified.v1",
        ]
        assert "work_order.verified.v1" in types_by_wo[wo2_id]
        assert [t for t in types_by_wo[wo3_id] if t.startswith("work_order.pm_")] == [
            "work_order.pm_created.v1",
            "work_order.pm_cancelled.v1",
        ]
        assert "work_order.cancelled.v1" in types_by_wo[wo3_id]

    # Unauthorized internal lookup key rejected
    bad_lookup = await real_db_client.post(
        "/internal/work-orders/pm-lookup",
        headers={"X-Internal-Service-Key": "wrong-key"},
        json={"organization_id": str(fx["org_id"]), "pm_occurrence_id": str(occ1_id)},
    )
    assert bad_lookup.status_code == 401

    await engine.dispose()


@pytest.mark.anyio
async def test_phase4_pm_action_permissions_do_not_expand_visibility_scope(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Custom roles with ONLY retry_generation/reissue/skip MUST stay ASSIGNED_ONLY."""
    org_id = await _create_org("Action Scope Org", "UTC")
    for perm in (
        "pm.occurrences.retry_generation",
        "pm.occurrences.reissue",
        "pm.occurrences.skip",
    ):
        _uid, token = await _create_custom_role_user(
            f"custom-{perm}-{uuid4().hex[:4]}@p4.test",
            org_id,
            f"CUST_{uuid4().hex[:6].upper()}",
            [perm],
        )
        res = await real_db_client.post(
            "/internal/pm/authorize",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {token}",
            },
            json={"required_permission": perm},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["authorized"] is True
        assert body["visibility_scope"] == "ASSIGNED_ONLY"


@pytest.mark.anyio
async def test_core_migration_0034_roundtrip_and_metadata_parity(
    clean_db: None,
) -> None:
    """Verify Core migration 0034 -> 0033 -> 0034 round-trip, metadata parity & OpenAPI."""
    alembic_cfg = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    alembic_cfg.set_main_option(
        "script_location", str(Path(__file__).resolve().parents[2] / "migrations")
    )
    settings = get_settings()
    sync_engine = create_engine(settings.sync_database_url)

    try:
        command.downgrade(alembic_cfg, "0033")
        with sync_engine.connect() as conn:
            assert (
                conn.execute(text("SELECT version_num FROM public.alembic_version;")).scalar_one()
                == "0033"
            )
            wo_tbl = conn.execute(
                text(
                    "SELECT count(*) FROM information_schema.tables "
                    "WHERE table_schema = 'core' AND table_name = 'work_orders';"
                )
            ).scalar_one()
            assert wo_tbl == 0

        command.upgrade(alembic_cfg, "head")
        with sync_engine.connect() as conn:
            assert (
                conn.execute(text("SELECT version_num FROM public.alembic_version;")).scalar_one()
                == "0043"
            )
            p4_tables = {
                "work_orders",
                "work_order_origins",
                "work_order_assignments",
                "work_order_checklists",
                "work_order_status_history",
                "inbox_events",
                "organization_settings",
            }
            mc = MigrationContext.configure(
                conn,
                opts={
                    "include_schemas": True,
                    "include_object": lambda obj, name, type_, reflected, cmp: (
                        getattr(obj, "schema", None) == "core"
                        and (
                            name in p4_tables
                            or getattr(getattr(obj, "table", None), "name", None) in p4_tables
                        )
                    ),
                },
            )
            diffs = autogenerate.compare_metadata(mc, Base.metadata)
            assert diffs == [], f"Unexpected Core Phase 4 metadata diffs: {diffs}"
    finally:
        command.upgrade(alembic_cfg, "head")
        sync_engine.dispose()

    # OpenAPI exposes /api/v1/work-orders* and excludes /internal/work-orders/pm-lookup
    app = create_app()
    paths = set(app.openapi()["paths"].keys())
    assert "/api/v1/work-orders" in paths
    assert "/api/v1/work-orders/{work_order_id}" in paths
    assert "/api/v1/work-orders/{work_order_id}/verification" in paths
    assert "/api/v1/work-orders/{work_order_id}/close" in paths
    assert "/api/v1/work-orders/{work_order_id}/cancel" in paths
    assert "/internal/work-orders/pm-lookup" not in paths


@pytest.mark.anyio
async def test_internal_pm_lookup_cancelled_cross_org_missing_and_auth(
    clean_db: None,
    real_db_client: AsyncClient,
) -> None:
    """Verify POST /internal/work-orders/pm-lookup for CANCELLED, cross-org, missing & auth."""
    fx = await _seed_wo_core_fixture(require_verification=False)
    other_org_id = await _create_org("Other Lookup Org", "UTC")
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)

    mgr_hdr = {"Authorization": f"Bearer {fx['manager_token']}"}
    occ_id = uuid4()
    env = _make_pm_command_envelope(fx, pm_occurrence_id=occ_id)
    assert await consumer.process_raw_message(json.dumps(env).encode("utf-8")) == "ACK"

    wo_list = (
        await real_db_client.get(
            "/api/v1/work-orders",
            params={"pm_occurrence_id": str(occ_id)},
            headers=mgr_hdr,
        )
    ).json()
    assert len(wo_list["items"]) == 1
    wo_id = wo_list["items"][0]["id"]

    # Cancel through the real Work Order lifecycle endpoint
    cancel_res = await real_db_client.post(
        f"/api/v1/work-orders/{wo_id}/cancel",
        headers=mgr_hdr,
        json={"reason": "Equipment offline for scheduled rebuild"},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "CANCELLED"

    # A. CANCELLED Work Order lookup returns found=True, exact work_order_id, status=CANCELLED
    res_cancelled = await real_db_client.post(
        "/internal/work-orders/pm-lookup",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
        json={"organization_id": str(fx["org_id"]), "pm_occurrence_id": str(occ_id)},
    )
    assert res_cancelled.status_code == 200
    body_cancelled = res_cancelled.json()
    assert body_cancelled["found"] is True
    assert body_cancelled["work_order_id"] == wo_id
    assert body_cancelled["status"] == "CANCELLED"
    assert body_cancelled["cancelled_at"] is not None
    assert body_cancelled["cancellation_reason"] == "Equipment offline for scheduled rebuild"

    # B. Cross-organization lookup MUST return found=False with zero data leakage
    res_cross_org = await real_db_client.post(
        "/internal/work-orders/pm-lookup",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
        json={"organization_id": str(other_org_id), "pm_occurrence_id": str(occ_id)},
    )
    assert res_cross_org.status_code == 200
    body_cross = res_cross_org.json()
    assert body_cross["found"] is False
    assert body_cross["work_order_id"] is None
    assert body_cross["work_order_number"] is None
    assert body_cross["status"] is None

    # C. Missing occurrence linkage in valid organization returns found=False
    res_missing = await real_db_client.post(
        "/internal/work-orders/pm-lookup",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
        json={"organization_id": str(fx["org_id"]), "pm_occurrence_id": str(uuid4())},
    )
    assert res_missing.status_code == 200
    body_missing = res_missing.json()
    assert body_missing["found"] is False
    assert body_missing["work_order_id"] is None
    assert body_missing["status"] is None

    # D. Missing and invalid internal service keys are rejected with 401
    res_no_key = await real_db_client.post(
        "/internal/work-orders/pm-lookup",
        json={"organization_id": str(fx["org_id"]), "pm_occurrence_id": str(occ_id)},
    )
    assert res_no_key.status_code == 401

    res_bad_key = await real_db_client.post(
        "/internal/work-orders/pm-lookup",
        headers={"X-Internal-Service-Key": "invalid-internal-key"},
        json={"organization_id": str(fx["org_id"]), "pm_occurrence_id": str(occ_id)},
    )
    assert res_bad_key.status_code == 401

    await engine.dispose()
