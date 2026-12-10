"""Stage S1 — PM Occurrence Multi-Checklist Provenance & Immutable Source Snapshot tests."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import autogenerate, command
from alembic.config import Config
from alembic.migration import MigrationContext
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.database import alembic_filters as pm_alembic_env
from app.database.base import PmBase
from app.integrations.core_domain.client import (
    CoreAssetValidation,
    CoreAuthContext,
)
from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    BatchAssetActivationStatus,
    BatchAssetValidationStatus,
    BatchStatus,
    FirstDueMode,
    FrequencyType,
    IntervalUnit,
    OccurrenceStatus,
    ScheduleStatus,
)
from app.modules.preventive_maintenance.models.assignment import (
    AssignmentBatch,
    AssignmentBatchAsset,
    AssignmentBatchChecklistSource,
    PmSchedule,
    ScheduleCheckpointRule,
)
from app.modules.preventive_maintenance.services.evaluation_service import PmEvaluationService
from app.modules.preventive_maintenance.services.reconciliation_service import (
    PmReconciliationService,
)
from tests.api.test_pm_phase2_integration import InMemoryCoreStub, _make_pm_app_with_stub
from tests.conftest import make_pm_test_settings


@pytest.mark.asyncio
async def test_stage_s1_multi_checklist_occurrence_provenance_grouping_and_reissue(
    clean_pm_db,
) -> None:
    org_id = uuid4()
    planner_id = uuid4()
    tech_id = uuid4()
    asset_a = uuid4()
    asset_b = uuid4()

    tpl_a, ver_a = uuid4(), uuid4()
    tpl_b, ver_b = uuid4(), uuid4()
    tpl_c, ver_c = uuid4(), uuid4()
    tpl_d, ver_d = uuid4(), uuid4()

    now_utc = datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc)
    future_utc = now_utc + timedelta(days=10)

    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        async with session_factory() as session:
            batch = AssignmentBatch(
                batch_code="PMB-710001",
                organization_id=org_id,
                name="4-Source Multi-Checklist Batch",
                checklist_template_id=tpl_a,
                checklist_template_version_id=ver_a,
                checklist_template_code_snapshot="CHK-001",
                checklist_template_name_snapshot="Cleaning & Housekeeping",
                checklist_version_number_snapshot=1,
                assignee_type=AssigneeType.TECHNICIAN.value,
                assignee_user_id=tech_id,
                assignee_name_snapshot="Alex Tech",
                effective_start_date=date(2026, 12, 1),
                first_due_mode=FirstDueMode.IMMEDIATE.value,
                status=BatchStatus.ACTIVE.value,
                created_by_user_id=planner_id,
                updated_by_user_id=planner_id,
            )
            session.add(batch)
            await session.flush()

            for idx, (tid, vid, code, name) in enumerate(
                [
                    (tpl_a, ver_a, "CHK-001", "Cleaning & Housekeeping"),
                    (tpl_b, ver_b, "CHK-002", "Lubrication & Greasing"),
                    (tpl_c, ver_c, "CHK-003", "Oil & Fluid Management"),
                    (tpl_d, ver_d, "CHK-004", "Filtration & Strainers"),
                ],
                start=1,
            ):
                session.add(
                    AssignmentBatchChecklistSource(
                        assignment_batch_id=batch.id,
                        organization_id=org_id,
                        checklist_template_id=tid,
                        checklist_template_version_id=vid,
                        checklist_template_code_snapshot=code,
                        checklist_template_name_snapshot=name,
                        checklist_version_number_snapshot=idx,
                        display_order=idx,
                    )
                )

            sched_a = PmSchedule(
                schedule_code="PMS-710001",
                organization_id=org_id,
                assignment_batch_id=batch.id,
                asset_id=asset_a,
                asset_code_snapshot="AST-A",
                asset_name_snapshot="CNC Mill A",
                checklist_template_id=tpl_a,
                checklist_template_version_id=ver_a,
                checklist_template_code_snapshot="CHK-001",
                checklist_template_name_snapshot="Cleaning & Housekeeping",
                checklist_version_number_snapshot=1,
                assignee_type=AssigneeType.TECHNICIAN.value,
                assignee_user_id=tech_id,
                assignee_name_snapshot="Alex Tech",
                effective_start_date=date(2026, 12, 1),
                first_due_mode=FirstDueMode.IMMEDIATE.value,
                timezone="UTC",
                status=ScheduleStatus.ACTIVE.value,
                next_evaluation_due_at=now_utc - timedelta(hours=1),
                created_by_user_id=planner_id,
                updated_by_user_id=planner_id,
            )
            sched_b = PmSchedule(
                schedule_code="PMS-710002",
                organization_id=org_id,
                assignment_batch_id=batch.id,
                asset_id=asset_b,
                asset_code_snapshot="AST-B",
                asset_name_snapshot="CNC Mill B",
                checklist_template_id=tpl_a,
                checklist_template_version_id=ver_a,
                checklist_template_code_snapshot="CHK-001",
                checklist_template_name_snapshot="Cleaning & Housekeeping",
                checklist_version_number_snapshot=1,
                assignee_type=AssigneeType.TECHNICIAN.value,
                assignee_user_id=tech_id,
                assignee_name_snapshot="Alex Tech",
                effective_start_date=date(2026, 12, 1),
                first_due_mode=FirstDueMode.IMMEDIATE.value,
                timezone="UTC",
                status=ScheduleStatus.ACTIVE.value,
                next_evaluation_due_at=now_utc - timedelta(hours=1),
                created_by_user_id=planner_id,
                updated_by_user_id=planner_id,
            )
            session.add_all([sched_a, sched_b])
            await session.flush()

            session.add_all(
                [
                    AssignmentBatchAsset(
                        assignment_batch_id=batch.id,
                        organization_id=org_id,
                        asset_id=asset_a,
                        asset_code_snapshot="AST-A",
                        asset_name_snapshot="CNC Mill A",
                        validation_status=BatchAssetValidationStatus.VALID.value,
                        activation_status=BatchAssetActivationStatus.ACTIVE.value,
                        pm_schedule_id=sched_a.id,
                    ),
                    AssignmentBatchAsset(
                        assignment_batch_id=batch.id,
                        organization_id=org_id,
                        asset_id=asset_b,
                        asset_code_snapshot="AST-B",
                        asset_name_snapshot="CNC Mill B",
                        validation_status=BatchAssetValidationStatus.VALID.value,
                        activation_status=BatchAssetActivationStatus.ACTIVE.value,
                        pm_schedule_id=sched_b.id,
                    ),
                ]
            )

            # Asset A has 4 sources, ONLY Checklist A and Checklist C are due at now_utc
            # Asset B has ONLY Checklist A due at now_utc (single-source occurrence)
            rules_spec_a = [
                (
                    tpl_a,
                    ver_a,
                    "CHK-001",
                    "Cleaning & Housekeeping",
                    1,
                    "CP-A1",
                    now_utc - timedelta(minutes=30),
                    1,
                ),
                (tpl_b, ver_b, "CHK-002", "Lubrication & Greasing", 2, "CP-B1", future_utc, 2),
                (
                    tpl_c,
                    ver_c,
                    "CHK-003",
                    "Oil & Fluid Management",
                    3,
                    "CP-C1",
                    now_utc - timedelta(minutes=15),
                    3,
                ),
                (tpl_d, ver_d, "CHK-004", "Filtration & Strainers", 4, "CP-D1", future_utc, 4),
            ]
            for tid, vid, code, name, vnum, cp_code, due_dt, order in rules_spec_a:
                session.add(
                    ScheduleCheckpointRule(
                        pm_schedule_id=sched_a.id,
                        organization_id=org_id,
                        checklist_template_id=tid,
                        checklist_template_version_id=vid,
                        checklist_template_code_snapshot=code,
                        checklist_template_name_snapshot=name,
                        checklist_version_number_snapshot=vnum,
                        template_group_id=vid,
                        template_checkpoint_id=uuid4(),
                        checkpoint_code_snapshot=cp_code,
                        group_name_snapshot=name,
                        prompt_snapshot=f"Check {cp_code}",
                        response_type_snapshot="BOOLEAN",
                        is_required_snapshot=True,
                        display_order=order,
                        frequency_type=FrequencyType.TIME_BASED.value,
                        interval_value=1,
                        interval_unit=IntervalUnit.DAY.value,
                        is_active=True,
                        first_due_at=due_dt,
                        next_due_at=due_dt,
                        created_by_user_id=planner_id,
                        updated_by_user_id=planner_id,
                    )
                )

            session.add(
                ScheduleCheckpointRule(
                    pm_schedule_id=sched_b.id,
                    organization_id=org_id,
                    checklist_template_id=tpl_a,
                    checklist_template_version_id=ver_a,
                    checklist_template_code_snapshot="CHK-001",
                    checklist_template_name_snapshot="Cleaning & Housekeeping",
                    checklist_version_number_snapshot=1,
                    template_group_id=ver_a,
                    template_checkpoint_id=uuid4(),
                    checkpoint_code_snapshot="CP-A2",
                    group_name_snapshot="Cleaning & Housekeeping",
                    prompt_snapshot="Asset B clean",
                    response_type_snapshot="BOOLEAN",
                    is_required_snapshot=False,
                    display_order=1,
                    frequency_type=FrequencyType.TIME_BASED.value,
                    interval_value=1,
                    interval_unit=IntervalUnit.DAY.value,
                    is_active=True,
                    first_due_at=now_utc - timedelta(minutes=10),
                    next_due_at=now_utc - timedelta(minutes=10),
                    created_by_user_id=planner_id,
                    updated_by_user_id=planner_id,
                )
            )
            await session.commit()

        # Run evaluator tick
        async with session_factory() as session:
            eval_svc = PmEvaluationService(session, clock=lambda: now_utc)
            summary = await eval_svc.evaluate_due_batch(evaluation_at=now_utc, batch_size=10)
            assert summary.occurrences_created == 2

        # Verify Asset A occurrence has strictly Checklist A & C (2 sources), Asset B has 1
        stub = InMemoryCoreStub()
        stub.tokens["planner-token"] = CoreAuthContext(
            authorized=True,
            status_code=200,
            user_id=planner_id,
            organization_id=org_id,
            organization_timezone="UTC",
            effective_permissions=["pm.occurrences.view"],
            visibility_scope="ORG_SCOPED",
        )
        stub.assets[asset_a] = (
            org_id,
            CoreAssetValidation(
                asset_id=asset_a,
                eligible=True,
                asset_code="AST-A",
                asset_name="CNC Mill A",
            ),
        )
        stub.assets[asset_b] = (
            org_id,
            CoreAssetValidation(
                asset_id=asset_b,
                eligible=True,
                asset_code="AST-B",
                asset_name="CNC Mill B",
            ),
        )
        app, app_engine = _make_pm_app_with_stub(stub)
        try:
            async with AsyncClient(
                transport=ASGITransport(app=app),
                base_url="http://pm-test",
            ) as client:
                headers = {"Authorization": "Bearer planner-token"}
                list_res = await client.get("/api/v1/pm/occurrences", headers=headers)
                assert list_res.status_code == 200, list_res.text
                occs_by_asset = {o["asset_id"]: o for o in list_res.json()["items"]}

                occ_a_summary = occs_by_asset[str(asset_a)]
                assert occ_a_summary["is_multi_checklist"] is True
                occ_a_codes = [
                    s["checklist_template_code"]
                    for s in occ_a_summary["checklist_sources_snapshot"]
                ]
                assert occ_a_codes == ["CHK-001", "CHK-003"]
                assert occ_a_summary["checkpoint_count"] == 2

                occ_b_summary = occs_by_asset[str(asset_b)]
                assert occ_b_summary["is_multi_checklist"] is False
                occ_b_codes = [
                    s["checklist_template_code"]
                    for s in occ_b_summary["checklist_sources_snapshot"]
                ]
                assert occ_b_codes == ["CHK-001"]

                detail_res = await client.get(
                    f"/api/v1/pm/occurrences/{occ_a_summary['id']}",
                    headers=headers,
                )
                detail_a = detail_res.json()
                cp_by_code = {
                    c["checkpoint_code_snapshot"]: c for c in detail_a["checkpoint_rules"]
                }
                assert cp_by_code["CP-A1"]["checklist_template_id"] == str(tpl_a)
                assert cp_by_code["CP-A1"]["checklist_template_version_id"] == str(ver_a)
                assert cp_by_code["CP-A1"]["checklist_version_number_snapshot"] == 1
                assert cp_by_code["CP-C1"]["checklist_template_id"] == str(tpl_c)
                assert cp_by_code["CP-C1"]["checklist_template_version_id"] == str(ver_c)
                assert cp_by_code["CP-C1"]["checklist_version_number_snapshot"] == 3

                # Calendar filtered by Checklist C returns Asset A's occurrence
                cal_c = await client.get(
                    "/api/v1/pm/calendar",
                    headers=headers,
                    params={
                        "from_at": (now_utc - timedelta(days=1)).isoformat(),
                        "to_at": (now_utc + timedelta(days=1)).isoformat(),
                        "checklist_template_id": str(tpl_c),
                    },
                )
                assert cal_c.status_code == 200
                assert cal_c.json()["total"] == 1
                assert cal_c.json()["items"][0]["asset_id"] == str(asset_a)
                cal_cp = cal_c.json()["items"][0]["checkpoints"][0]
                assert cal_cp["checkpoint_code_snapshot"] == "CP-C1"
        finally:
            await app_engine.dispose()

        # Mark Asset A occurrence CANCELLED and verify Reissue preserves provenance
        async with session_factory() as session:
            rec_svc = PmReconciliationService(session)
            await session.execute(
                text(
                    "UPDATE pm.schedule_occurrences "
                    "SET status = :st, is_open = false, cancelled_at = :cat "
                    "WHERE id = :oid"
                ),
                {
                    "st": OccurrenceStatus.CANCELLED.value,
                    "cat": now_utc,
                    "oid": occ_a_summary["id"],
                },
            )
            await session.commit()

            reissued = await rec_svc.reissue_cancelled_occurrence(
                organization_id=org_id,
                occurrence_id=occ_a_summary["id"],
                reason="Reissue multi-checklist test",
            )
            assert reissued.is_multi_checklist is True
            assert [s["checklist_template_code"] for s in reissued.checklist_sources_snapshot] == [
                "CHK-001",
                "CHK-003",
            ]
            reissued_cps = {r.checkpoint_code_snapshot: r for r in reissued.checkpoint_rules}
            assert reissued_cps["CP-A1"].checklist_template_id == tpl_a
            assert reissued_cps["CP-C1"].checklist_template_id == tpl_c
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_stage_s1_migration_0007_backfill_roundtrip_and_metadata_parity(
    clean_pm_db,
) -> None:
    pm_root = Path(__file__).resolve().parents[2]
    cfg = Config(str(pm_root / "alembic.ini"))
    cfg.set_main_option("script_location", str(pm_root / "migrations"))

    settings = make_pm_test_settings()
    sync_engine = create_engine(settings.sync_database_url)

    try:
        command.downgrade(cfg, "0006")
        org_id = uuid4()
        user_id = uuid4()
        tpl_id = uuid4()
        ver_id = uuid4()
        batch_id = uuid4()
        sched_id = uuid4()
        sched_rule_id = uuid4()
        occ_id = uuid4()
        occ_rule_id = uuid4()

        with sync_engine.begin() as conn:
            rev = conn.execute(
                text("SELECT version_num FROM public.alembic_version_pm;")
            ).scalar_one()
            assert rev == "0006"
            conn.execute(
                text(
                    "INSERT INTO pm.assignment_batches ("
                    "id, organization_id, batch_code, name, checklist_template_id, "
                    "checklist_template_version_id, checklist_template_code_snapshot, "
                    "checklist_template_name_snapshot, checklist_version_number_snapshot, "
                    "assignee_type, assignee_user_id, effective_start_date, status, "
                    "created_by_user_id, updated_by_user_id"
                    ") VALUES ("
                    ":bid, :oid, 'PMB-990001', 'Legacy 0006', :tid, :vid, 'CHK-001', 'Cleaning', "
                    "1, 'TECHNICIAN', :uid, DATE '2026-12-01', 'ACTIVE', :uid, :uid)"
                ),
                {"bid": batch_id, "oid": org_id, "tid": tpl_id, "vid": ver_id, "uid": user_id},
            )
            conn.execute(
                text(
                    "INSERT INTO pm.pm_schedules ("
                    "id, organization_id, assignment_batch_id, schedule_code, asset_id, "
                    "checklist_template_id, checklist_template_version_id, "
                    "checklist_template_code_snapshot, checklist_template_name_snapshot, "
                    "checklist_version_number_snapshot, assignee_type, assignee_user_id, "
                    "effective_start_date, timezone, timezone_source, status, "
                    "created_by_user_id, updated_by_user_id"
                    ") VALUES ("
                    ":sid, :oid, :bid, 'PMS-990001', :aid, :tid, :vid, 'CHK-001', 'Cleaning', 1, "
                    "'TECHNICIAN', :uid, DATE '2026-12-01', 'UTC', 'ORGANIZATION_FALLBACK', "
                    "'ACTIVE', :uid, :uid)"
                ),
                {
                    "sid": sched_id,
                    "oid": org_id,
                    "bid": batch_id,
                    "aid": uuid4(),
                    "tid": tpl_id,
                    "vid": ver_id,
                    "uid": user_id,
                },
            )
            conn.execute(
                text(
                    "INSERT INTO pm.schedule_checkpoint_rules ("
                    "id, organization_id, pm_schedule_id, checklist_template_id, "
                    "checklist_template_version_id, checklist_template_code_snapshot, "
                    "checklist_template_name_snapshot, checklist_version_number_snapshot, "
                    "template_group_id, template_checkpoint_id, checkpoint_code_snapshot, "
                    "group_name_snapshot, prompt_snapshot, response_type_snapshot, "
                    "is_required_snapshot, display_order, frequency_type, interval_value, "
                    "interval_unit, is_active, created_by_user_id, updated_by_user_id"
                    ") VALUES ("
                    ":rid, :oid, :sid, :tid, :vid, 'CHK-001', 'Cleaning', 1, :vid, :cid, "
                    "'CP-900', 'Cleaning', 'Legacy prompt', 'BOOLEAN', true, 1, 'TIME_BASED', "
                    "1, 'DAY', true, :uid, :uid)"
                ),
                {
                    "rid": sched_rule_id,
                    "oid": org_id,
                    "sid": sched_id,
                    "tid": tpl_id,
                    "vid": ver_id,
                    "cid": uuid4(),
                    "uid": user_id,
                },
            )
            conn.execute(
                text(
                    "INSERT INTO pm.schedule_occurrences ("
                    "id, occurrence_code, organization_id, assignment_batch_id, pm_schedule_id, "
                    "asset_id, checklist_template_id, checklist_template_version_id, "
                    "checklist_template_code_snapshot, checklist_template_name_snapshot, "
                    "checklist_version_number_snapshot, assignee_type, assignee_user_id, "
                    "occurrence_key, idempotency_key, due_at, evaluated_at, timezone_snapshot, "
                    "trigger_reason, status, is_open"
                    ") VALUES ("
                    ":occ_id, 'PMO-990001', :oid, :bid, :sid, :aid, :tid, :vid, 'CHK-001', "
                    "'Cleaning', 1, 'TECHNICIAN', :uid, 'occ:legacy:990001', 'pm:legacy:990001', "
                    "NOW(), NOW(), 'UTC', 'SCHEDULED', 'DUE', true)"
                ),
                {
                    "occ_id": occ_id,
                    "oid": org_id,
                    "bid": batch_id,
                    "sid": sched_id,
                    "aid": uuid4(),
                    "tid": tpl_id,
                    "vid": ver_id,
                    "uid": user_id,
                },
            )
            conn.execute(
                text(
                    "INSERT INTO pm.occurrence_checkpoint_rules ("
                    "id, organization_id, occurrence_id, pm_schedule_id, "
                    "schedule_checkpoint_rule_id, template_group_id, template_checkpoint_id, "
                    "checkpoint_code_snapshot, group_name_snapshot, prompt_snapshot, "
                    "response_type_snapshot, is_required_snapshot, display_order, frequency_type, "
                    "interval_value, interval_unit, photo_evidence_policy, video_evidence_policy, "
                    "document_evidence_policy, rule_due_at, is_open"
                    ") VALUES ("
                    ":orid, :oid, :occ_id, :sid, :srid, :vid, :cid, 'CP-900', 'Cleaning', "
                    "'Legacy prompt', 'BOOLEAN', true, 1, 'TIME_BASED', 1, 'DAY', 'DISABLED', "
                    "'DISABLED', 'DISABLED', NOW(), true)"
                ),
                {
                    "orid": occ_rule_id,
                    "oid": org_id,
                    "occ_id": occ_id,
                    "sid": sched_id,
                    "srid": sched_rule_id,
                    "vid": ver_id,
                    "cid": uuid4(),
                },
            )

        command.upgrade(cfg, "head")
        with sync_engine.connect() as conn:
            rev = conn.execute(
                text("SELECT version_num FROM public.alembic_version_pm;")
            ).scalar_one()
            assert rev == "0007"
            occ_row = conn.execute(
                text(
                    "SELECT is_multi_checklist, checklist_sources_snapshot "
                    "FROM pm.schedule_occurrences WHERE id = :occ_id"
                ),
                {"occ_id": occ_id},
            ).one()
            assert occ_row[0] is False
            assert len(occ_row[1]) == 1
            assert occ_row[1][0]["checklist_template_id"] == str(tpl_id)
            assert occ_row[1][0]["checklist_template_version_id"] == str(ver_id)

            rule_row = conn.execute(
                text(
                    "SELECT checklist_template_id, checklist_template_version_id, "
                    "checklist_template_code_snapshot, checklist_template_name_snapshot, "
                    "checklist_version_number_snapshot "
                    "FROM pm.occurrence_checkpoint_rules WHERE id = :orid"
                ),
                {"orid": occ_rule_id},
            ).one()
            assert rule_row[0] == tpl_id
            assert rule_row[1] == ver_id
            assert rule_row[2] == "CHK-001"
            assert rule_row[3] == "Cleaning"
            assert rule_row[4] == 1

            # Verify zero unintended metadata diffs against PmBase.metadata
            mc = MigrationContext.configure(
                conn,
                opts={
                    "include_schemas": True,
                    "include_object": pm_alembic_env.include_object,
                    "version_table_schema": "public",
                },
            )
            diff = autogenerate.compare_metadata(mc, PmBase.metadata)
            remove_diffs = [d for d in diff if d[0] in ("remove_table", "remove_column")]
            assert remove_diffs == []
    finally:
        command.upgrade(cfg, "head")
        sync_engine.dispose()
