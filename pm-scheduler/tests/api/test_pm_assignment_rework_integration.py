"""PM Assignment Rework integration tests (Multi-Checklist provenance, gate, calendar & CSV)."""

from __future__ import annotations

from datetime import date, datetime, timezone
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from app.integrations.core_domain.client import (
    CoreAssetValidation,
    CoreAuthContext,
    CoreCheckpointSnapshot,
    CoreTemplateVersionSnapshot,
)
from tests.api.test_pm_phase2_integration import InMemoryCoreStub, _make_pm_app_with_stub


@pytest.mark.asyncio
async def test_multi_checklist_batch_preserves_provenance_and_blocks_activation(
    clean_pm_db,
) -> None:
    org_id = uuid4()
    planner_id = uuid4()
    tech_id = uuid4()
    asset_a = uuid4()
    asset_b = uuid4()

    tpl_a_id = uuid4()
    ver_a_id = uuid4()
    cp_a1_id = uuid4()

    tpl_b_id = uuid4()
    ver_b_id = uuid4()
    cp_b1_id = uuid4()

    stub = InMemoryCoreStub()
    stub.tokens["planner-token"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=planner_id,
        organization_id=org_id,
        organization_timezone="UTC",
        effective_permissions=[
            "pm.assignments.create",
            "pm.assignments.view",
            "pm.assignments.activate",
            "pm.occurrences.view",
        ],
        visibility_scope="ORG_SCOPED",
    )
    stub.technicians[tech_id] = (org_id, True, "Alex Tech", None)
    stub.assets[asset_a] = (
        org_id,
        CoreAssetValidation(
            asset_id=asset_a,
            eligible=True,
            asset_code="AST-101",
            asset_name="CNC Mill A",
            resolved_timezone="UTC",
            timezone_source="ORGANIZATION_FALLBACK",
        ),
    )
    stub.assets[asset_b] = (
        org_id,
        CoreAssetValidation(
            asset_id=asset_b,
            eligible=True,
            asset_code="AST-102",
            asset_name="CNC Mill B",
            resolved_timezone="UTC",
            timezone_source="ORGANIZATION_FALLBACK",
        ),
    )
    stub.templates[ver_a_id] = (
        org_id,
        True,
        CoreTemplateVersionSnapshot(
            template_id=tpl_a_id,
            template_code="CHK-CLEAN",
            template_name="Cleaning & Housekeeping",
            version_id=ver_a_id,
            version_number=1,
            content_hash="hash-a",
            checkpoints=[
                CoreCheckpointSnapshot(
                    template_group_id=ver_a_id,
                    group_catalog_id=tpl_a_id,
                    group_name_snapshot="Cleaning & Housekeeping",
                    group_display_order=1,
                    template_checkpoint_id=cp_a1_id,
                    code="CP-001",
                    prompt_snapshot="Clean chip conveyor",
                    response_type="BOOLEAN",
                    is_required=True,
                    display_order=1,
                )
            ],
        ),
        None,
    )
    stub.templates[ver_b_id] = (
        org_id,
        True,
        CoreTemplateVersionSnapshot(
            template_id=tpl_b_id,
            template_code="CHK-LUBE",
            template_name="Lubrication & Greasing",
            version_id=ver_b_id,
            version_number=2,
            content_hash="hash-b",
            checkpoints=[
                CoreCheckpointSnapshot(
                    template_group_id=ver_b_id,
                    group_catalog_id=tpl_b_id,
                    group_name_snapshot="Lubrication & Greasing",
                    group_display_order=1,
                    template_checkpoint_id=cp_b1_id,
                    code="CP-020",
                    prompt_snapshot="Grease linear guideways",
                    response_type="BOOLEAN",
                    is_required=False,
                    display_order=1,
                )
            ],
        ),
        None,
    )

    app, engine = _make_pm_app_with_stub(stub)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://pm-test",
        ) as client:
            headers = {"Authorization": "Bearer planner-token"}
            create_res = await client.post(
                "/api/v1/pm/assignments",
                headers=headers,
                json={
                    "name": None,
                    "checklist_template_version_ids": [str(ver_a_id), str(ver_b_id)],
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(tech_id),
                    "effective_start_date": date.today().isoformat(),
                    "first_due_mode": "IMMEDIATE",
                    "asset_ids": [str(asset_a), str(asset_b)],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(cp_a1_id),
                            "checklist_template_version_id": str(ver_a_id),
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "DAY",
                            "photo_evidence_policy": "REQUIRED",
                            "video_evidence_policy": "DISABLED",
                            "document_evidence_policy": "DISABLED",
                        },
                        {
                            "template_checkpoint_id": str(cp_b1_id),
                            "checklist_template_version_id": str(ver_b_id),
                            "is_required_snapshot": True,
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "WEEK",
                            "photo_evidence_policy": "DISABLED",
                            "video_evidence_policy": "OPTIONAL",
                            "document_evidence_policy": "DISABLED",
                        },
                    ],
                },
            )
            assert create_res.status_code == 201, create_res.text
            batch = create_res.json()
            assert batch["name"] == batch["batch_code"]
            assert batch["is_multi_checklist"] is True
            assert batch["activation_compatibility_blocked"] is False
            assert len(batch["checklist_sources"]) == 2
            assert {s["checklist_template_name_snapshot"] for s in batch["checklist_sources"]} == {
                "Cleaning & Housekeeping",
                "Lubrication & Greasing",
            }
            rules_by_cp = {r["template_checkpoint_id"]: r for r in batch["checkpoint_rules"]}
            assert rules_by_cp[str(cp_a1_id)]["checklist_template_id"] == str(tpl_a_id)
            assert rules_by_cp[str(cp_b1_id)]["checklist_template_id"] == str(tpl_b_id)
            assert rules_by_cp[str(cp_b1_id)]["checklist_template_name_snapshot"] == (
                "Lubrication & Greasing"
            )
            assert rules_by_cp[str(cp_b1_id)]["is_required_snapshot"] is True
            assert len(batch["schedules"]) == 2

            val_res = await client.post(
                f"/api/v1/pm/assignments/{batch['id']}/validate",
                headers=headers,
            )
            assert val_res.status_code == 200, val_res.text
            val_body = val_res.json()
            assert val_body["multi_checklist_compatible"] is True
            assert val_body["can_activate_all"] is True
            assert val_body["can_partially_activate"] is True
            assert val_body["compatibility_error"] is None

            act_res = await client.post(
                f"/api/v1/pm/assignments/{batch['id']}/activate",
                headers=headers,
                json={"allow_partial_activation": False},
            )
            assert act_res.status_code == 200, act_res.text
            act_body = act_res.json()
            assert act_body["status"] == "ACTIVE"
            assert len(act_body["schedules"]) == 2
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_calendar_filters_today_summary_and_csv_export(clean_pm_db) -> None:
    org_id = uuid4()
    planner_id = uuid4()
    tech_id = uuid4()
    asset_a = uuid4()
    tpl_a_id = uuid4()
    ver_a_id = uuid4()
    cp_day_id = uuid4()
    cp_week_id = uuid4()

    stub = InMemoryCoreStub()
    stub.tokens["planner-token"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=planner_id,
        organization_id=org_id,
        organization_timezone="UTC",
        effective_permissions=[
            "pm.assignments.create",
            "pm.assignments.view",
            "pm.assignments.activate",
            "pm.occurrences.view",
        ],
        visibility_scope="ORG_SCOPED",
    )
    stub.technicians[tech_id] = (org_id, True, "Alex Tech", None)
    stub.assets[asset_a] = (
        org_id,
        CoreAssetValidation(
            asset_id=asset_a,
            eligible=True,
            asset_code="AST-201",
            asset_name="Lathe 01",
            resolved_timezone="UTC",
            timezone_source="ORGANIZATION_FALLBACK",
        ),
    )
    stub.templates[ver_a_id] = (
        org_id,
        True,
        CoreTemplateVersionSnapshot(
            template_id=tpl_a_id,
            template_code="CHK-CLEAN",
            template_name="Cleaning & Housekeeping",
            version_id=ver_a_id,
            version_number=1,
            content_hash="hash-a",
            checkpoints=[
                CoreCheckpointSnapshot(
                    template_group_id=ver_a_id,
                    group_catalog_id=tpl_a_id,
                    group_name_snapshot="Cleaning & Housekeeping",
                    group_display_order=1,
                    template_checkpoint_id=cp_day_id,
                    code="CP-001",
                    prompt_snapshot="Daily wipe down",
                    response_type="BOOLEAN",
                    is_required=True,
                    display_order=1,
                ),
                CoreCheckpointSnapshot(
                    template_group_id=ver_a_id,
                    group_catalog_id=tpl_a_id,
                    group_name_snapshot="Cleaning & Housekeeping",
                    group_display_order=1,
                    template_checkpoint_id=cp_week_id,
                    code="CP-002",
                    prompt_snapshot="Weekly coolant check",
                    response_type="BOOLEAN",
                    is_required=False,
                    display_order=2,
                ),
            ],
        ),
        None,
    )

    app, engine = _make_pm_app_with_stub(stub)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://pm-test",
        ) as client:
            headers = {"Authorization": "Bearer planner-token"}
            today = date.today()
            create_res = await client.post(
                "/api/v1/pm/assignments",
                headers=headers,
                json={
                    "name": "Single Checklist Lathe PM",
                    "checklist_template_version_id": str(ver_a_id),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(tech_id),
                    "effective_start_date": today.isoformat(),
                    "first_due_mode": "IMMEDIATE",
                    "asset_ids": [str(asset_a)],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(cp_day_id),
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "DAY",
                        },
                        {
                            "template_checkpoint_id": str(cp_week_id),
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "WEEK",
                        },
                    ],
                },
            )
            assert create_res.status_code == 201, create_res.text
            batch = create_res.json()
            assert batch["is_multi_checklist"] is False

            act_res = await client.post(
                f"/api/v1/pm/assignments/{batch['id']}/activate",
                headers=headers,
                json={"allow_partial_activation": False},
            )
            assert act_res.status_code == 200, act_res.text

            now = datetime.now(timezone.utc)
            from_at = now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
            to_at = now.replace(hour=23, minute=59, second=59, microsecond=0).isoformat()

            cal_day = await client.get(
                "/api/v1/pm/calendar",
                headers=headers,
                params={
                    "from_at": from_at,
                    "to_at": to_at,
                    "checklist_template_id": str(tpl_a_id),
                    "interval_unit": "DAY",
                },
            )
            assert cal_day.status_code == 200, cal_day.text
            assert cal_day.json()["total"] == 1
            assert (
                cal_day.json()["items"][0]["checkpoints"][0]["checkpoint_code_snapshot"]
                == "CP-001"
            )

            today_res = await client.get(
                "/api/v1/pm/assignments/today-summary",
                headers=headers,
            )
            assert today_res.status_code == 200, today_res.text
            today_body = today_res.json()
            assert today_body["machine_count"] == 1
            assert today_body["total_checkpoint_count"] == 2

            today_tech = await client.get(
                "/api/v1/pm/assignments/today-summary",
                headers=headers,
                params={"assignee_user_id": str(tech_id)},
            )
            assert today_tech.status_code == 200, today_tech.text
            assert today_tech.json()["machine_count"] == 1

            today_other = await client.get(
                "/api/v1/pm/assignments/today-summary",
                headers=headers,
                params={"assignee_user_id": str(uuid4())},
            )
            assert today_other.status_code == 200, today_other.text
            assert today_other.json()["machine_count"] == 0

            csv_res = await client.get(
                "/api/v1/pm/calendar/export",
                headers=headers,
                params={"from_at": from_at, "to_at": to_at},
            )
            assert csv_res.status_code == 200
            assert "CP-001" in csv_res.text
            assert "Lathe 01" in csv_res.text

            # Generate today's occurrence (leave it OPEN / uncompleted) and verify
            # calendar still projects daily + weekly recurring checkpoints for future days.
            from datetime import timedelta

            from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

            from app.workers.due_evaluator import PmDueEvaluatorWorker
            from tests.conftest import make_pm_test_settings

            worker = PmDueEvaluatorWorker(
                async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False),
                make_pm_test_settings(),
            )
            await worker.process_cycle(evaluation_at=now + timedelta(minutes=5))

            # Verify Day 2 STILL generates a new occurrence even while Day 1 remains OPEN/overdue!
            day2_eval = await worker.process_cycle(evaluation_at=now + timedelta(days=1, minutes=5))
            assert day2_eval.occurrences_created == 1

            future_to = (now + timedelta(days=14)).replace(
                hour=23, minute=59, second=59, microsecond=0
            ).isoformat()
            cal_14d = await client.get(
                "/api/v1/pm/calendar",
                headers=headers,
                params={"from_at": from_at, "to_at": future_to, "page_size": 200},
            )
            assert cal_14d.status_code == 200, cal_14d.text
            assert cal_14d.json()["working_days"] == [1, 2, 3, 4, 5]
            items_14d = cal_14d.json()["items"]
            # Today has the persisted OCCURRENCE; working days in next 14 days have projected SCHEDULED_RULE_DUE
            assert any(it["item_type"] == "OCCURRENCE" for it in items_14d)
            projected_items = [it for it in items_14d if it["item_type"] == "SCHEDULED_RULE_DUE"]
            assert len(projected_items) >= 9
            # Zero items appear on Saturday (6) or Sunday (7) when working_days is Mon-Fri
            for it in items_14d:
                due_dt = datetime.fromisoformat(it["due_at"].replace("Z", "+00:00"))
                assert due_dt.isoweekday() in {1, 2, 3, 4, 5}
            # Tomorrow's today-summary also returns the projected daily checkpoint
            tomorrow_start = (now + timedelta(days=1)).replace(
                hour=0, minute=0, second=0, microsecond=0
            ).isoformat()
            tomorrow_end = (now + timedelta(days=1)).replace(
                hour=23, minute=59, second=59, microsecond=0
            ).isoformat()
            tmr_res = await client.get(
                "/api/v1/pm/assignments/today-summary",
                headers=headers,
                params={"from_at": tomorrow_start, "to_at": tomorrow_end},
            )
            assert tmr_res.status_code == 200, tmr_res.text
            assert tmr_res.json()["machine_count"] == 1
            assert tmr_res.json()["total_checkpoint_count"] >= 1
    finally:
        await engine.dispose()
