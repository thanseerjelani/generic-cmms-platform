"""Phase 4 Closeout Tests: Option A Skip Lifecycle, D9 Accounting, Concurrency,
Atomic Rollback, Multi-Rule/Multi-Asset Cadence, Authorization, and IDOR.

Runs exclusively against isolated ``cmms_test``.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictError, ServiceUnavailableError
from app.integrations.core_domain.client import CoreAuthContext, CorePmWorkOrderLookupResult
from app.modules.preventive_maintenance.enums import (
    OccurrenceStatus,
    OutboxStatus,
    SkippedCycleReason,
)
from app.modules.preventive_maintenance.models.assignment import PmSchedule
from app.modules.preventive_maintenance.models.occurrence import (
    OccurrenceCheckpointRule,
    PmOutboxEvent,
    ScheduleOccurrence,
    ScheduleSkippedCycle,
)
from app.modules.preventive_maintenance.services.evaluation_service import PmEvaluationService
from app.modules.preventive_maintenance.services.reconciliation_service import (
    PmReconciliationService,
)
from app.workers.due_evaluator import PmDueEvaluatorWorker
from tests.api.test_pm_phase2_integration import _make_pm_app_with_stub
from tests.api.test_pm_phase3_occurrences_and_calendar import _seed_phase3_fixture
from tests.api.test_pm_phase4_messaging_and_reconciliation import (
    Phase4CoreStub,
    _create_and_evaluate_due_occurrence,
)
from tests.conftest import make_pm_test_settings


def _grant_phase4_mgr_perms(stub: Phase4CoreStub) -> None:
    for perm in (
        "pm.occurrences.retry_generation",
        "pm.occurrences.reissue",
        "pm.occurrences.skip",
    ):
        if perm not in stub.tokens["mgr_a"].effective_permissions:
            stub.tokens["mgr_a"].effective_permissions.append(perm)
        if perm not in stub.tokens["mgr_b"].effective_permissions:
            stub.tokens["mgr_b"].effective_permissions.append(perm)


@pytest.mark.anyio
async def test_skip_eligible_states_due_generation_failed_and_cancelled_and_rejects_invalid(
    clean_pm_db: None,
) -> None:
    """Verify Skip succeeds for DUE, GENERATION_FAILED & CANCELLED, and rejects invalid states."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)
    _grant_phase4_mgr_perms(stub)

    # 1. DUE occurrence -> Skip succeeds, supersedes pending outbox, preserves grid & last_completed
    _batch1, sched1_id, occ_due_id = await _create_and_evaluate_due_occurrence(
        stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
    )
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    app, app_engine = _make_pm_app_with_stub(stub)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            skip_res = await client.post(
                f"/api/v1/pm/occurrences/{occ_due_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
                json={"reason": "Planned plant shutdown"},
            )
            assert skip_res.status_code == 200, skip_res.text
            body = skip_res.json()
            assert body["status"] == "SKIPPED"
            assert body["is_open"] is False
            assert all(r["is_open"] is False for r in body["checkpoint_rules"])
            assert (
                body["schedule_config_snapshot"]["skip_audit"]["reason"] == "Planned plant shutdown"
            )
            assert (
                body["schedule_config_snapshot"]["skip_audit"]["policy"]
                == "OPTION_A_PRESERVE_CADENCE"
            )

            # Repeated Skip MUST return 409 Conflict (no duplicate audit or double advancement)
            dup_skip = await client.post(
                f"/api/v1/pm/occurrences/{occ_due_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert dup_skip.status_code == 409

        async with sf() as session:
            # Pending legacy outbox row superseded so WO cannot be dispatched
            outbox_rows = list(
                (
                    await session.execute(
                        select(PmOutboxEvent).where(PmOutboxEvent.aggregate_id == str(occ_due_id))
                    )
                )
                .scalars()
                .all()
            )
            assert all(e.status == OutboxStatus.SUPERSEDED.value for e in outbox_rows)

            # Exactly 1 PLANNER_SKIPPED row for occ_due_id; last_completed_at untouched
            planner_rows = list(
                (
                    await session.execute(
                        select(ScheduleSkippedCycle).where(
                            ScheduleSkippedCycle.catchup_occurrence_id == occ_due_id,
                            ScheduleSkippedCycle.reason == SkippedCycleReason.PLANNER_SKIPPED.value,
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert len(planner_rows) == 1
            assert planner_rows[0].skipped_cycle_count == 1

            sched1 = (
                await session.execute(
                    select(PmSchedule)
                    .options(selectinload(PmSchedule.checkpoint_rules))
                    .where(PmSchedule.id == sched1_id)
                )
            ).scalar_one()
            by_cp = {r.template_checkpoint_id: r for r in sched1.checkpoint_rules}
            assert by_cp[ids["cp_daily"]].last_completed_at is None
            assert by_cp[ids["cp_daily"]].next_due_at is not None
            assert by_cp[ids["cp_daily"]].next_due_at > datetime.now(timezone.utc)
            # Non-included cp_monthly MUST remain completely untouched
            assert by_cp[ids["cp_monthly"]].last_completed_at is None
            assert by_cp[ids["cp_monthly"]].missed_cycles_count == 0

            # Running evaluator immediately after skip MUST NOT create a duplicate occurrence
            eval_worker = PmDueEvaluatorWorker(
                sf, settings, clock=lambda: datetime.now(timezone.utc)
            )
            eval_summary = await eval_worker.process_cycle()
            assert eval_summary.occurrences_created == 0
            # Pause sched1 so subsequent sub-case evaluations at eval_time do not re-trigger it
            sched1.status = "PAUSED"
            await session.commit()

        # 2. GENERATION_FAILED -> Skip succeeds
        _b2, _s2, occ_fail_id = await _create_and_evaluate_due_occurrence(
            stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
        )
        async with sf() as session:
            occ_fail = (
                await session.execute(
                    select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_fail_id)
                )
            ).scalar_one()
            occ_fail.status = OccurrenceStatus.GENERATION_FAILED.value
            await session.commit()

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            r_fail_skip = await client.post(
                f"/api/v1/pm/occurrences/{occ_fail_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
                json={"reason": "Asset under overhaul"},
            )
            assert r_fail_skip.status_code == 200
            assert r_fail_skip.json()["status"] == "SKIPPED"

        async with sf() as session:
            sched2 = (
                await session.execute(select(PmSchedule).where(PmSchedule.id == _s2))
            ).scalar_one()
            sched2.status = "PAUSED"
            await session.commit()

        # 3. CANCELLED holding open memberships:
        #    - Rejected (409) when Core reports linked WO is NOT cancelled (e.g. IN_PROGRESS)
        #    - Succeeds (200) when Core confirms linked WO IS CANCELLED
        _b3, _s3, occ_cancel_id = await _create_and_evaluate_due_occurrence(
            stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
        )
        wo3_id = uuid4()
        async with sf() as session:
            occ_c = (
                await session.execute(
                    select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_cancel_id)
                )
            ).scalar_one()
            occ_c.status = OccurrenceStatus.CANCELLED.value
            occ_c.is_open = False
            occ_c.work_order_id = wo3_id
            occ_c.cancelled_at = datetime.now(timezone.utc)
            occ_c.cancellation_reason = "Cancelled"
            await session.commit()

        stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(
            found=True,
            work_order_id=wo3_id,
            work_order_number="WO-000099",
            status="IN_PROGRESS",
        )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            r_active_wo = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_active_wo.status_code == 409

            stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(
                found=True,
                work_order_id=wo3_id,
                work_order_number="WO-000099",
                status="CANCELLED",
            )
            r_cancel_skip = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
                json={"reason": "Waiving cancelled cycle"},
            )
            assert r_cancel_skip.status_code == 200
            assert r_cancel_skip.json()["status"] == "SKIPPED"

        async with sf() as session:
            sched3 = (
                await session.execute(select(PmSchedule).where(PmSchedule.id == _s3))
            ).scalar_one()
            sched3.status = "PAUSED"
            await session.commit()

        # 4. Reject GENERATED, GENERATION_REQUESTED, COMPLETED, superseded CANCELLED & no-open-rules
        _b4, _s4, occ_gen_id = await _create_and_evaluate_due_occurrence(
            stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
        )
        async with sf() as session:
            occ_g = (
                await session.execute(
                    select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_gen_id)
                )
            ).scalar_one()
            occ_g.status = OccurrenceStatus.GENERATION_REQUESTED.value
            await session.commit()
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_gen_id}/skip",
                    headers={"Authorization": "Bearer mgr_a"},
                )
            ).status_code == 409

        async with sf() as session:
            occ_g = (
                await session.execute(
                    select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_gen_id)
                )
            ).scalar_one()
            occ_g.status = OccurrenceStatus.GENERATED.value
            occ_g.work_order_id = uuid4()
            await session.commit()
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_gen_id}/skip",
                    headers={"Authorization": "Bearer mgr_a"},
                )
            ).status_code == 409

        # Complete occ_gen_id -> COMPLETED must reject Skip (409)
        async with sf() as session:
            await PmEvaluationService(session).advance_rules_for_occurrence_completion(
                occurrence_id=occ_gen_id,
                qualifying_completion_at_utc=datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc),
            )
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_gen_id}/skip",
                    headers={"Authorization": "Bearer mgr_a"},
                )
            ).status_code == 409

        # Superseded CANCELLED (already reissued) -> Skip must reject (409)
        _b5, _s5, occ_sup_id = await _create_and_evaluate_due_occurrence(
            stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
        )
        async with sf() as session:
            occ_s = (
                await session.execute(
                    select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_sup_id)
                )
            ).scalar_one()
            occ_s.status = OccurrenceStatus.CANCELLED.value
            occ_s.is_open = False
            await session.commit()
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            reissue_r = await client.post(
                f"/api/v1/pm/occurrences/{occ_sup_id}/reissue",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert reissue_r.status_code == 201
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_sup_id}/skip",
                    headers={"Authorization": "Bearer mgr_a"},
                )
            ).status_code == 409
    finally:
        await app_engine.dispose()
        await engine.dispose()


@pytest.mark.anyio
async def test_skip_preserves_d9_missed_cycles_without_double_counting_and_multi_rule_grid(
    clean_pm_db: None,
) -> None:
    """Verify exact D9 accounting (no double-counting) and multi-rule Option A grid."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)
    _grant_phase4_mgr_perms(stub)

    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    # Create a batch with 2 rules on asset_a (UTC): cp_daily (1 DAY) & cp_weekly (1 WEEK)
    # Effective start: 2026-12-01 -> first_due: daily=Dec 2 00:00, weekly=Dec 8 00:00
    app, app_engine = _make_pm_app_with_stub(stub)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            c_res = await client.post(
                "/api/v1/pm/assignments",
                headers={"Authorization": "Bearer mgr_a"},
                json={
                    "name": "D9 + Multi-Rule Skip Batch",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(ids["tech_1"]),
                    "effective_start_date": "2026-12-01",
                    "first_due_mode": "INTERVAL_AFTER_EFFECTIVE",
                    "asset_ids": [str(ids["asset_a"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_daily"]),
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "DAY",
                        },
                        {
                            "template_checkpoint_id": str(ids["cp_weekly"]),
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "WEEK",
                        },
                    ],
                },
            )
            assert c_res.status_code == 201
            batch_id = UUID(c_res.json()["id"])
            act = await client.post(
                f"/api/v1/pm/assignments/{batch_id}/activate",
                headers={"Authorization": "Bearer mgr_a"},
                json={},
            )
            assert act.status_code == 200
            sched_id = UUID(act.json()["schedules"][0]["id"])
    finally:
        await app_engine.dispose()

    # Evaluator runs on Dec 10 12:00 UTC -> BOTH cp_daily (due Dec 2) & cp_weekly (due Dec 8) due.
    # D9 records WORKER_DOWNTIME for cp_daily: Dec 3..10 = 8 missed cycles (last_missed_at Dec 10).
    # D9 records 0 missed cycles for cp_weekly (due Dec 8; next weekly is Dec 15 > Dec 10).
    eval_ts = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)
    worker = PmDueEvaluatorWorker(sf, settings, clock=lambda: eval_ts)
    assert (await worker.process_cycle()).occurrences_created == 1

    async with sf() as session:
        occ = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.pm_schedule_id == sched_id)
            )
        ).scalar_one()
        occ_id = occ.id

    # Planner skips at Dec 10 18:00 UTC (same day after D9 ran -> ZERO extra missed cycles!)
    skip_ts = datetime(2026, 12, 10, 18, 0, tzinfo=timezone.utc)
    async with sf() as session:
        reconciler = PmReconciliationService(session)
        await reconciler.skip_occurrence(
            organization_id=ids["org_a"],
            occurrence_id=occ_id,
            actor_user_id=stub.tokens["mgr_a"].user_id,
            reason="Holiday shutdown",
            now=skip_ts,
        )

    async with sf() as session:
        sched = (
            await session.execute(
                select(PmSchedule)
                .options(selectinload(PmSchedule.checkpoint_rules))
                .where(PmSchedule.id == sched_id)
            )
        ).scalar_one()
        by_cp = {r.template_checkpoint_id: r for r in sched.checkpoint_rules}

        # cp_daily: grid anchored Dec 1 00:00 -> next strictly > Dec 10 18:00 is Dec 11 00:00 UTC!
        assert by_cp[ids["cp_daily"]].next_due_at == datetime(
            2026, 12, 11, 0, 0, tzinfo=timezone.utc
        )
        assert by_cp[ids["cp_daily"]].last_completed_at is None
        # 8 WORKER_DOWNTIME (Dec 3..10) + 1 PLANNER_SKIPPED (Dec 2) = 9 (zero double counting!)
        assert by_cp[ids["cp_daily"]].missed_cycles_count == 9

        # cp_weekly: grid anchored Dec 1 00:00 (Dec 8, Dec 15...) -> next is Dec 15 00:00 UTC!
        assert by_cp[ids["cp_weekly"]].next_due_at == datetime(
            2026, 12, 15, 0, 0, tzinfo=timezone.utc
        )
        assert by_cp[ids["cp_weekly"]].last_completed_at is None
        assert by_cp[ids["cp_weekly"]].missed_cycles_count == 1

        skip_rows = list(
            (
                await session.execute(
                    select(ScheduleSkippedCycle).where(
                        ScheduleSkippedCycle.pm_schedule_id == sched_id
                    )
                )
            )
            .scalars()
            .all()
        )
        reasons_counts = sorted((r.reason, r.skipped_cycle_count) for r in skip_rows)
        assert reasons_counts == [
            ("PLANNER_SKIPPED", 1),
            ("PLANNER_SKIPPED", 1),
            ("WORKER_DOWNTIME", 8),
        ]

    await engine.dispose()


@pytest.mark.anyio
async def test_skip_concurrency_atomic_rollback_and_rbac_idor_enforcement(
    clean_pm_db: None,
) -> None:
    """Verify concurrent skips (1 succeeds, rest 409), atomic rollback, and RBAC/IDOR."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)
    _grant_phase4_mgr_perms(stub)

    # Custom role A: ASSIGNED_ONLY with pm.occurrences.skip for tech_2 (unassigned to asset_a!)
    stub.tokens["skip_only_tech2"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=stub.tokens["tech_2"].user_id,
        organization_id=ids["org_a"],
        user_full_name="Tech Two Skip Only",
        organization_timezone="UTC",
        effective_permissions=["pm.occurrences.skip"],
        team_ids=[],
        is_globally_location_scoped=True,
        visibility_scope="ASSIGNED_ONLY",
        accessible_asset_ids=None,
    )
    # Supervisor scoped to asset_b only (cannot see asset_a!)
    stub.tokens["sup_asset_b_only"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=uuid4(),
        organization_id=ids["org_a"],
        user_full_name="Sup Asset B Only",
        organization_timezone="UTC",
        effective_permissions=["pm.occurrences.skip", "pm.occurrences.view_scoped"],
        team_ids=[],
        is_globally_location_scoped=False,
        accessible_asset_ids=[ids["asset_b"]],
        visibility_scope="ORG_SCOPED",
    )

    _b, _sched_id, occ_id = await _create_and_evaluate_due_occurrence(
        stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
    )
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    # 1. Atomic rollback verification: force DB error during flush -> zero partial mutation
    async with sf() as session:
        reconciler = PmReconciliationService(session)
        orig_flush = session.flush

        async def _boom_flush(*args: object, **kwargs: object) -> None:
            raise RuntimeError("Simulated DB failure before commit")

        session.flush = _boom_flush  # type: ignore[method-assign]
        with pytest.raises(RuntimeError, match="Simulated DB failure"):
            await reconciler.skip_occurrence(
                organization_id=ids["org_a"],
                occurrence_id=occ_id,
                reason="Should roll back",
            )
        session.flush = orig_flush  # type: ignore[method-assign]
        await session.rollback()

    async with sf() as session:
        occ_check = (
            await session.execute(
                select(ScheduleOccurrence)
                .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                .where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        assert occ_check.status == OccurrenceStatus.DUE.value
        assert occ_check.is_open is True
        assert all(r.is_open is True for r in occ_check.checkpoint_rules)
        planner_cnt = len(
            (
                await session.execute(
                    select(ScheduleSkippedCycle).where(
                        ScheduleSkippedCycle.reason == SkippedCycleReason.PLANNER_SKIPPED.value
                    )
                )
            )
            .scalars()
            .all()
        )
        assert planner_cnt == 0

    # 2. RBAC & IDOR checks
    app, app_engine = _make_pm_app_with_stub(stub)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            # Missing pm.occurrences.skip -> 403
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_id}/skip",
                    headers={"Authorization": "Bearer tech_1"},
                )
            ).status_code == 403
            # Has pm.occurrences.skip but ASSIGNED_ONLY and unassigned -> IDOR-safe 404
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_id}/skip",
                    headers={"Authorization": "Bearer skip_only_tech2"},
                )
            ).status_code == 404
            # Cross-org manager -> IDOR-safe 404
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_id}/skip",
                    headers={"Authorization": "Bearer mgr_b"},
                )
            ).status_code == 404
            # Out-of-scope asset/location supervisor -> IDOR-safe 404
            assert (
                await client.post(
                    f"/api/v1/pm/occurrences/{occ_id}/skip",
                    headers={"Authorization": "Bearer sup_asset_b_only"},
                )
            ).status_code == 404
    finally:
        await app_engine.dispose()

    # 3. Concurrent Skip race: 4 concurrent sessions -> strictly 1 succeeds, 3 raise ConflictError
    async def _attempt_skip() -> str:
        async with sf() as sess:
            try:
                await PmReconciliationService(sess).skip_occurrence(
                    organization_id=ids["org_a"],
                    occurrence_id=occ_id,
                    actor_user_id=stub.tokens["mgr_a"].user_id,
                    reason="Concurrent skip race",
                )
                return "OK"
            except ConflictError:
                return "CONFLICT"

    outcomes = await asyncio.gather(*[_attempt_skip() for _ in range(4)])
    assert outcomes.count("OK") == 1
    assert outcomes.count("CONFLICT") == 3

    async with sf() as session:
        planner_rows = list(
            (
                await session.execute(
                    select(ScheduleSkippedCycle).where(
                        ScheduleSkippedCycle.catchup_occurrence_id == occ_id,
                        ScheduleSkippedCycle.reason == SkippedCycleReason.PLANNER_SKIPPED.value,
                    )
                )
            )
            .scalars()
            .all()
        )
        assert len(planner_rows) == 1
        # Verify open memberships all closed on occ_id
        open_mem = list(
            (
                await session.execute(
                    select(OccurrenceCheckpointRule).where(
                        OccurrenceCheckpointRule.occurrence_id == occ_id,
                        OccurrenceCheckpointRule.is_open.is_(True),
                    )
                )
            )
            .scalars()
            .all()
        )
        assert len(open_mem) == 0

    await engine.dispose()


@pytest.mark.anyio
async def test_skip_multi_asset_distinct_frequencies_assigned_only_allow_and_late_d9(
    clean_pm_db: None,
) -> None:
    """Verify same checkpoint on 2 assets with different frequencies/TZ, assigned-only allow,
    late D9 non-double-counting, and no-open-memberships 409."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)
    _grant_phase4_mgr_perms(stub)
    stub.tokens["assigned_tech1_skip"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=ids["tech_1"],
        organization_id=ids["org_a"],
        user_full_name="Tech One Assigned Skip",
        organization_timezone="UTC",
        effective_permissions=["pm.occurrences.skip"],
        team_ids=[],
        is_globally_location_scoped=True,
        visibility_scope="ASSIGNED_ONLY",
        accessible_asset_ids=None,
    )

    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    app, app_engine = _make_pm_app_with_stub(stub)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            # Batch 1: asset_a (UTC), cp_daily every 1 DAY
            b1 = await client.post(
                "/api/v1/pm/assignments",
                headers={"Authorization": "Bearer mgr_a"},
                json={
                    "name": "Asset A Daily",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(ids["tech_1"]),
                    "effective_start_date": "2026-12-09",
                    "first_due_mode": "INTERVAL_AFTER_EFFECTIVE",
                    "asset_ids": [str(ids["asset_a"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_daily"]),
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "DAY",
                        }
                    ],
                },
            )
            assert b1.status_code == 201
            act1 = await client.post(
                f"/api/v1/pm/assignments/{b1.json()['id']}/activate",
                headers={"Authorization": "Bearer mgr_a"},
                json={},
            )
            sched_a_id = UUID(act1.json()["schedules"][0]["id"])

            # Batch 2: asset_b (Asia/Kolkata), SAME cp_daily every 1 WEEK
            b2 = await client.post(
                "/api/v1/pm/assignments",
                headers={"Authorization": "Bearer mgr_a"},
                json={
                    "name": "Asset B Weekly",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(ids["tech_1"]),
                    "effective_start_date": "2026-12-09",
                    "first_due_mode": "INTERVAL_AFTER_EFFECTIVE",
                    "asset_ids": [str(ids["asset_b"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_daily"]),
                            "frequency_type": "TIME_BASED",
                            "interval_value": 1,
                            "interval_unit": "WEEK",
                        }
                    ],
                },
            )
            assert b2.status_code == 201
            act2 = await client.post(
                f"/api/v1/pm/assignments/{b2.json()['id']}/activate",
                headers={"Authorization": "Bearer mgr_a"},
                json={},
            )
            sched_b_id = UUID(act2.json()["schedules"][0]["id"])

        # Evaluator runs Dec 12 12:00 UTC -> asset_a due Dec 10 (D9 records Dec 11-12 = 2 missed);
        # asset_b not yet due (Dec 16 IST)
        worker = PmDueEvaluatorWorker(
            sf, settings, clock=lambda: datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
        )
        assert (await worker.process_cycle()).occurrences_created == 1

        async with sf() as session:
            occ_a = (
                await session.execute(
                    select(ScheduleOccurrence).where(
                        ScheduleOccurrence.pm_schedule_id == sched_a_id
                    )
                )
            ).scalar_one()
            occ_a_id = occ_a.id
            sched_b_before = (
                await session.execute(
                    select(PmSchedule)
                    .options(selectinload(PmSchedule.checkpoint_rules))
                    .where(PmSchedule.id == sched_b_id)
                )
            ).scalar_one()
            b_due_before = sched_b_before.checkpoint_rules[0].next_due_at

        # Planner skips asset_a on Dec 14 15:00 UTC -> 2 WORKER_DOWNTIME (Dec 11-12) preserved,
        # 2 OPEN_OCCURRENCE_ACTIVE (Dec 13-14) added (no double count!), 1 PLANNER_SKIPPED (Dec 10),
        # next_due_at = Dec 15 00:00 UTC
        async with sf() as session:
            await PmReconciliationService(session).skip_occurrence(
                organization_id=ids["org_a"],
                occurrence_id=occ_a_id,
                actor_user_id=ids["tech_1"],
                reason="Late skip after downtime",
                now=datetime(2026, 12, 14, 15, 0, tzinfo=timezone.utc),
            )

        async with sf() as session:
            sched_a = (
                await session.execute(
                    select(PmSchedule)
                    .options(selectinload(PmSchedule.checkpoint_rules))
                    .where(PmSchedule.id == sched_a_id)
                )
            ).scalar_one()
            assert sched_a.checkpoint_rules[0].next_due_at == datetime(
                2026, 12, 15, 0, 0, tzinfo=timezone.utc
            )
            assert sched_a.checkpoint_rules[0].missed_cycles_count == 5
            rows = list(
                (
                    await session.execute(
                        select(ScheduleSkippedCycle).where(
                            ScheduleSkippedCycle.pm_schedule_id == sched_a_id
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert sorted((r.reason, r.skipped_cycle_count) for r in rows) == [
                ("OPEN_OCCURRENCE_ACTIVE", 2),
                ("PLANNER_SKIPPED", 1),
                ("WORKER_DOWNTIME", 2),
            ]
            # Asset B completely untouched!
            sched_b_after = (
                await session.execute(
                    select(PmSchedule)
                    .options(selectinload(PmSchedule.checkpoint_rules))
                    .where(PmSchedule.id == sched_b_id)
                )
            ).scalar_one()
            assert sched_b_after.checkpoint_rules[0].next_due_at == b_due_before
            assert sched_b_after.checkpoint_rules[0].missed_cycles_count == 0

        # Now evaluate asset_b on Dec 17 00:00 UTC and let ASSIGNED_ONLY tech_1 skip their own!
        worker2 = PmDueEvaluatorWorker(
            sf, settings, clock=lambda: datetime(2026, 12, 17, 0, 0, tzinfo=timezone.utc)
        )
        # asset_a Dec 15 + asset_b Dec 16
        assert (await worker2.process_cycle()).occurrences_created == 2
        async with sf() as session:
            occ_b = (
                await session.execute(
                    select(ScheduleOccurrence).where(
                        ScheduleOccurrence.pm_schedule_id == sched_b_id
                    )
                )
            ).scalar_one()
            occ_b_id = occ_b.id

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            r_self = await client.post(
                f"/api/v1/pm/occurrences/{occ_b_id}/skip",
                headers={"Authorization": "Bearer assigned_tech1_skip"},
                json={"reason": "Assigned user skip"},
            )
            assert r_self.status_code == 200
            assert r_self.json()["status"] == "SKIPPED"

            # Zero open memberships on a CANCELLED occurrence -> 409 Conflict
            occ_a2 = (
                await session.execute(
                    select(ScheduleOccurrence)
                    .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                    .where(
                        ScheduleOccurrence.pm_schedule_id == sched_a_id,
                        ScheduleOccurrence.id != occ_a_id,
                    )
                )
            ).scalar_one()
            occ_a2.status = OccurrenceStatus.CANCELLED.value
            occ_a2.is_open = False
            for m in occ_a2.checkpoint_rules:
                m.is_open = False
            await session.commit()
            r_no_open = await client.post(
                f"/api/v1/pm/occurrences/{occ_a2.id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_no_open.status_code == 409
    finally:
        await app_engine.dispose()
        await engine.dispose()


class _FailClosedLookupCoreStub(Phase4CoreStub):
    """Phase4CoreStub extension supporting lookup error injection and call capture."""

    def __init__(self) -> None:
        super().__init__()
        self.lookup_error: Exception | None = None
        self.recorded_lookups: list[tuple[UUID, UUID]] = []

    async def lookup_pm_work_order(
        self,
        *,
        organization_id: UUID,
        pm_occurrence_id: UUID,
    ) -> CorePmWorkOrderLookupResult:
        self.recorded_lookups.append((organization_id, pm_occurrence_id))
        if self.lookup_error is not None:
            raise self.lookup_error
        return await super().lookup_pm_work_order(
            organization_id=organization_id,
            pm_occurrence_id=pm_occurrence_id,
        )


@pytest.mark.anyio
async def test_skip_cancelled_occurrence_fail_closed_core_lookup_validation(
    clean_pm_db: None,
) -> None:
    """Fail-closed Core lookup guard for CANCELLED occurrences with a linked work_order_id.

    Verifies every rejected case leaves occurrence status, open checkpoint memberships,
    schedule rule next_due_at, skipped-cycle history, and pending outbox untouched, and
    only permits Skip when Core returns found=True + matching work_order_id + CANCELLED.
    """
    stub_base, ids = _seed_phase3_fixture()
    stub = _FailClosedLookupCoreStub()
    stub.__dict__.update(stub_base.__dict__)
    _grant_phase4_mgr_perms(stub)

    _b, sched_id, occ_cancel_id = await _create_and_evaluate_due_occurrence(
        stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
    )
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    wo_id = uuid4()
    async with sf() as session:
        occ = (
            await session.execute(
                select(ScheduleOccurrence)
                .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                .where(ScheduleOccurrence.id == occ_cancel_id)
            )
        ).scalar_one()
        occ.status = OccurrenceStatus.CANCELLED.value
        occ.is_open = False
        occ.work_order_id = wo_id
        occ.cancelled_at = datetime(2026, 12, 5, 9, 0, tzinfo=timezone.utc)
        occ.cancellation_reason = "Cancelled in Core"
        await session.commit()

        sched_before = (
            await session.execute(
                select(PmSchedule)
                .options(selectinload(PmSchedule.checkpoint_rules))
                .where(PmSchedule.id == sched_id)
            )
        ).scalar_one()
        next_due_before = {r.id: r.next_due_at for r in sched_before.checkpoint_rules}
        outbox_before = list(
            (
                await session.execute(
                    select(PmOutboxEvent).where(PmOutboxEvent.aggregate_id == str(occ_cancel_id))
                )
            )
            .scalars()
            .all()
        )
        assert len(outbox_before) >= 1
        assert all(ev.status == OutboxStatus.PENDING.value for ev in outbox_before)

    async def _assert_persisted_state_unchanged() -> None:
        async with sf() as session:
            occ_cur = (
                await session.execute(
                    select(ScheduleOccurrence)
                    .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                    .where(ScheduleOccurrence.id == occ_cancel_id)
                )
            ).scalar_one()
            assert occ_cur.status == OccurrenceStatus.CANCELLED.value
            assert occ_cur.is_open is False
            assert occ_cur.work_order_id == wo_id
            assert len(occ_cur.checkpoint_rules) >= 1
            assert all(m.is_open is True for m in occ_cur.checkpoint_rules)

            sched_cur = (
                await session.execute(
                    select(PmSchedule)
                    .options(selectinload(PmSchedule.checkpoint_rules))
                    .where(PmSchedule.id == sched_id)
                )
            ).scalar_one()
            assert {r.id: r.next_due_at for r in sched_cur.checkpoint_rules} == next_due_before
            assert all(r.last_completed_at is None for r in sched_cur.checkpoint_rules)

            skip_rows = list(
                (
                    await session.execute(
                        select(ScheduleSkippedCycle).where(
                            ScheduleSkippedCycle.reason == SkippedCycleReason.PLANNER_SKIPPED.value
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert len(skip_rows) == 0

            outbox_cur = list(
                (
                    await session.execute(
                        select(PmOutboxEvent).where(
                            PmOutboxEvent.aggregate_id == str(occ_cancel_id)
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert all(ev.status == OutboxStatus.PENDING.value for ev in outbox_cur)

    app, app_engine = _make_pm_app_with_stub(stub)
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://pm-test"
        ) as client:
            # 1. found=False -> 409 Conflict
            stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(found=False)
            r_not_found = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_not_found.status_code == 409
            await _assert_persisted_state_unchanged()

            # 2. found=True + CANCELLED but mismatched work_order_id -> 409 Conflict
            stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(
                found=True,
                work_order_id=uuid4(),
                work_order_number="WO-OTHER",
                status="CANCELLED",
            )
            r_mismatch = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_mismatch.status_code == 409
            await _assert_persisted_state_unchanged()

            # 3. found=True + matching work_order_id but status=IN_PROGRESS -> 409 Conflict
            stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(
                found=True,
                work_order_id=wo_id,
                work_order_number="WO-000100",
                status="IN_PROGRESS",
            )
            r_in_progress = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_in_progress.status_code == 409
            await _assert_persisted_state_unchanged()

            # 4. found=True + matching work_order_id but status=COMPLETED -> 409 Conflict
            stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(
                found=True,
                work_order_id=wo_id,
                work_order_number="WO-000100",
                status="COMPLETED",
            )
            r_completed = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_completed.status_code == 409
            await _assert_persisted_state_unchanged()

            # 5. found=True + matching work_order_id but status=OPEN -> 409 Conflict
            stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(
                found=True,
                work_order_id=wo_id,
                work_order_number="WO-000100",
                status="OPEN",
            )
            r_open = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_open.status_code == 409
            await _assert_persisted_state_unchanged()

            # 6. Core lookup raises ServiceUnavailableError -> 503 (fail closed, never skips)
            stub.lookup_error = ServiceUnavailableError("Core backend unreachable")
            r_unavail = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
            )
            assert r_unavail.status_code == 503
            await _assert_persisted_state_unchanged()

            # 7. Positive case: found=True + exact work_order_id + status=CANCELLED -> 200 OK
            stub.lookup_error = None
            stub.wo_lookups[occ_cancel_id] = CorePmWorkOrderLookupResult(
                found=True,
                work_order_id=wo_id,
                work_order_number="WO-000100",
                status="CANCELLED",
            )
            r_ok = await client.post(
                f"/api/v1/pm/occurrences/{occ_cancel_id}/skip",
                headers={"Authorization": "Bearer mgr_a"},
                json={"reason": "Core confirmed cancellation"},
            )
            assert r_ok.status_code == 200
            assert r_ok.json()["status"] == "SKIPPED"
            assert r_ok.json()["is_open"] is False
            assert all(r["is_open"] is False for r in r_ok.json()["checkpoint_rules"])

            # Verify every Core lookup received the exact caller organization_id & occurrence_id
            assert len(stub.recorded_lookups) == 7
            assert all(
                org == ids["org_a"] and occ_arg == occ_cancel_id
                for org, occ_arg in stub.recorded_lookups
            )

        async with sf() as session:
            skip_rows_after = list(
                (
                    await session.execute(
                        select(ScheduleSkippedCycle).where(
                            ScheduleSkippedCycle.reason == SkippedCycleReason.PLANNER_SKIPPED.value
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert len(skip_rows_after) == 1
            outbox_after = list(
                (
                    await session.execute(
                        select(PmOutboxEvent).where(
                            PmOutboxEvent.aggregate_id == str(occ_cancel_id)
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert all(ev.status == OutboxStatus.SUPERSEDED.value for ev in outbox_after)
    finally:
        await app_engine.dispose()
        await engine.dispose()
