"""End-to-end Phase 3 PM Scheduler tests: Occurrences, Worker Concurrency, D9 Catch-Up,
Calendar/Agenda APIs, RBAC/IDOR, Legacy Location Backfill, and Migration 0004 Backfill.

Runs exclusively against the isolated ``cmms_test`` PostgreSQL database using real
independent AsyncSessions and real ``PmDueEvaluatorWorker`` instances.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

import pytest
from alembic import autogenerate, command
from alembic.config import Config
from alembic.migration import MigrationContext
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.database import alembic_filters as pm_alembic_env
from app.database.base import PmBase
from app.integrations.core_domain.client import (
    CoreAssetLocationItem,
    CoreAssetValidation,
    CoreAuthContext,
    CoreCheckpointSnapshot,
    CoreResolveAssetLocationsResult,
    CoreTemplateVersionSnapshot,
)
from app.modules.preventive_maintenance.services.evaluation_service import PmEvaluationService
from app.workers.due_evaluator import PmDueEvaluatorWorker
from tests.api.test_pm_phase2_integration import (
    InMemoryCoreStub,
    _auth,
    _make_pm_app_with_stub,
)
from tests.conftest import make_pm_test_settings


class Phase3CoreStub(InMemoryCoreStub):
    """Extends Phase 2 Core stub with location-tree & legacy asset-location resolution."""

    def __init__(self) -> None:
        super().__init__()
        self.location_children: dict[UUID, list[UUID]] = {}
        self.resolve_calls: int = 0

    async def resolve_asset_locations(
        self,
        *,
        user_authorization: str | None,
        required_permission: str,
        asset_ids: list[UUID] | None = None,
        filter_location_id: UUID | None = None,
    ) -> CoreResolveAssetLocationsResult:
        self.resolve_calls += 1
        auth = await self.authorize(
            user_authorization=user_authorization,
            required_permission=required_permission,
        )
        assert auth.organization_id is not None
        org_id = auth.organization_id
        scoped_set = (
            set(auth.accessible_asset_ids) if auth.accessible_asset_ids is not None else None
        )

        items: list[CoreAssetLocationItem] = []
        for aid in asset_ids or []:
            entry = self.assets.get(aid)
            if entry is None or entry[0] != org_id:
                continue
            if scoped_set is not None and aid not in scoped_set:
                continue
            items.append(CoreAssetLocationItem(asset_id=aid, location_id=entry[1].location_id))

        matching: list[UUID] | None = None
        if filter_location_id is not None:
            # BFS over location tree
            queue = [filter_location_id]
            visited: list[UUID] = []
            while queue:
                cur = queue.pop(0)
                if cur in visited:
                    continue
                visited.append(cur)
                queue.extend(self.location_children.get(cur, []))
            matching = visited

        return CoreResolveAssetLocationsResult(
            auth=auth,
            asset_locations=items,
            matching_location_ids=matching,
        )


def _seed_phase3_fixture() -> tuple[Phase3CoreStub, dict[str, UUID]]:
    stub = Phase3CoreStub()
    org_a = uuid4()
    org_b = uuid4()
    mgr_a = uuid4()
    mgr_b = uuid4()
    sup_a = uuid4()
    tech_1 = uuid4()
    tech_2 = uuid4()
    custom_ro = uuid4()
    team_1 = uuid4()

    loc_plant = uuid4()
    loc_line_1 = uuid4()
    loc_line_2 = uuid4()
    stub.location_children[loc_plant] = [loc_line_1, loc_line_2]

    tpl_id = uuid4()
    ver_pub_id = uuid4()
    grp_1 = uuid4()
    cp_daily = uuid4()
    cp_weekly = uuid4()
    cp_monthly = uuid4()

    asset_a = uuid4()
    asset_b = uuid4()
    asset_inactive = uuid4()

    mgr_perms = [
        "pm.assignments.view",
        "pm.assignments.view_scoped",
        "pm.assignments.create",
        "pm.assignments.activate",
        "pm.assignments.pause",
        "pm.assignments.resume",
        "pm.assignments.archive",
        "pm.schedules.view",
        "pm.schedules.view_scoped",
        "pm.occurrences.view",
        "pm.occurrences.view_scoped",
    ]
    stub.tokens["mgr_a"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=mgr_a,
        organization_id=org_a,
        user_full_name="Manager Alpha",
        organization_timezone="Asia/Kolkata",
        effective_permissions=mgr_perms,
        visibility_scope="ORG_SCOPED",
    )
    stub.tokens["mgr_b"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=mgr_b,
        organization_id=org_b,
        user_full_name="Manager Beta",
        organization_timezone="UTC",
        effective_permissions=mgr_perms,
        visibility_scope="ORG_SCOPED",
    )
    stub.tokens["sup_line1"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=sup_a,
        organization_id=org_a,
        user_full_name="Supervisor Line 1",
        organization_timezone="Asia/Kolkata",
        effective_permissions=[
            "pm.assignments.view",
            "pm.assignments.view_scoped",
            "pm.schedules.view",
            "pm.schedules.view_scoped",
            "pm.occurrences.view",
            "pm.occurrences.view_scoped",
        ],
        is_globally_location_scoped=False,
        accessible_asset_ids=[asset_a],
        visibility_scope="ORG_SCOPED",
    )
    stub.tokens["tech_1"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=tech_1,
        organization_id=org_a,
        user_full_name="Tech One",
        organization_timezone="Asia/Kolkata",
        effective_permissions=[
            "pm.assignments.view",
            "pm.schedules.view",
            "pm.occurrences.view",
        ],
        team_ids=[team_1],
        visibility_scope="ASSIGNED_ONLY",
    )
    stub.tokens["tech_2"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=tech_2,
        organization_id=org_a,
        user_full_name="Tech Two",
        organization_timezone="Asia/Kolkata",
        effective_permissions=[
            "pm.assignments.view",
            "pm.schedules.view",
            "pm.occurrences.view",
        ],
        team_ids=[],
        visibility_scope="ASSIGNED_ONLY",
    )
    stub.tokens["custom_occ_scoped"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=custom_ro,
        organization_id=org_a,
        user_full_name="Custom Auditor",
        organization_timezone="UTC",
        effective_permissions=["pm.occurrences.view", "pm.occurrences.view_scoped"],
        visibility_scope="ORG_SCOPED",
    )
    stub.tokens["no_pm_perms"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=uuid4(),
        organization_id=org_a,
        user_full_name="No PM User",
        organization_timezone="UTC",
        effective_permissions=["assets.read"],
        visibility_scope="ASSIGNED_ONLY",
    )

    snap = CoreTemplateVersionSnapshot(
        template_id=tpl_id,
        template_code="CHK-000010",
        template_name="Phase 3 CNC Checklist",
        version_id=ver_pub_id,
        version_number=1,
        content_hash="b" * 64,
        checkpoints=[
            CoreCheckpointSnapshot(
                template_group_id=grp_1,
                group_catalog_id=uuid4(),
                group_name_snapshot="Lubrication & Greasing",
                group_display_order=1,
                template_checkpoint_id=cp_daily,
                code="CHKLIB-017",
                prompt_snapshot="Check lubrication oil level.",
                response_type="BOOLEAN",
                is_required=True,
                display_order=1,
            ),
            CoreCheckpointSnapshot(
                template_group_id=grp_1,
                group_catalog_id=uuid4(),
                group_name_snapshot="Lubrication & Greasing",
                group_display_order=1,
                template_checkpoint_id=cp_weekly,
                code="CHKLIB-021",
                prompt_snapshot="Measure guideway clearance.",
                response_type="NUMERIC",
                is_required=True,
                display_order=2,
                unit="mm",
            ),
            CoreCheckpointSnapshot(
                template_group_id=grp_1,
                group_catalog_id=uuid4(),
                group_name_snapshot="Mechanical Inspection, Wear & Replacement",
                group_display_order=2,
                template_checkpoint_id=cp_monthly,
                code="CHKLIB-064",
                prompt_snapshot="Inspect drive belts.",
                response_type="TEXT",
                is_required=False,
                display_order=3,
            ),
        ],
    )
    stub.templates[ver_pub_id] = (org_a, True, snap, None)
    stub.technicians[tech_1] = (org_a, True, "Tech One", None)
    stub.teams[team_1] = (org_a, True, "Mechanical Crew A", None)

    def _ok_asset(
        aid: UUID,
        code: str,
        name: str,
        loc_id: UUID,
        tz: str,
        tz_src: Literal["ASSET_LOCATION", "ANCESTOR_LOCATION", "ORGANIZATION_FALLBACK"],
    ) -> CoreAssetValidation:
        return CoreAssetValidation(
            asset_id=aid,
            eligible=True,
            asset_code=code,
            asset_name=name,
            location_id=loc_id,
            resolved_timezone=tz,
            timezone_source=tz_src,
        )

    stub.assets[asset_a] = (
        org_a,
        _ok_asset(asset_a, "AST-000101", "Lathe A", loc_line_1, "UTC", "ASSET_LOCATION"),
    )
    stub.assets[asset_b] = (
        org_a,
        _ok_asset(
            asset_b, "AST-000102", "Lathe B", loc_line_2, "Asia/Kolkata", "ANCESTOR_LOCATION"
        ),
    )
    stub.assets[asset_inactive] = (
        org_a,
        CoreAssetValidation(
            asset_id=asset_inactive,
            eligible=False,
            error_code="ASSET_INACTIVE",
            error_message="Asset is INACTIVE.",
            asset_code="AST-000199",
            asset_name="Retired Mill",
            location_id=loc_line_2,
        ),
    )

    return stub, {
        "org_a": org_a,
        "org_b": org_b,
        "tech_1": tech_1,
        "team_1": team_1,
        "loc_plant": loc_plant,
        "loc_line_1": loc_line_1,
        "loc_line_2": loc_line_2,
        "ver_pub_id": ver_pub_id,
        "cp_daily": cp_daily,
        "cp_weekly": cp_weekly,
        "cp_monthly": cp_monthly,
        "asset_a": asset_a,
        "asset_b": asset_b,
        "asset_inactive": asset_inactive,
    }


@pytest.mark.anyio
async def test_occurrence_grouping_immutability_completion_advancement_and_outbox(
    clean_pm_db: None,
) -> None:
    """Verify grouping, DG-4 MIN due_at, 7-field snapshots, outbox staging, open-occurrence
    protection, multi-asset independence, and selective completion recurrence advancement."""
    stub, ids = _seed_phase3_fixture()
    application, engine = _make_pm_app_with_stub(stub)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        # Create multi-asset batch (Lathe A in UTC, Lathe B in Asia/Kolkata) with 3 intervals:
        # cp_daily = 1 DAY, cp_weekly = 7 DAYS, cp_monthly = 1 MONTH
        create_res = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Phase 3 Multi-Asset Recurrence Batch",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-01-01",
                "first_due_mode": "INTERVAL_AFTER_EFFECTIVE",
                "asset_ids": [str(ids["asset_a"]), str(ids["asset_b"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_daily"]),
                        "interval_value": 1,
                        "interval_unit": "DAY",
                        "photo_evidence_policy": "REQUIRED",
                        "video_evidence_policy": "DISABLED",
                        "document_evidence_policy": "OPTIONAL",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_weekly"]),
                        "interval_value": 7,
                        "interval_unit": "DAY",
                        "photo_evidence_policy": "OPTIONAL",
                        "video_evidence_policy": "REQUIRED",
                        "document_evidence_policy": "DISABLED",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_monthly"]),
                        "interval_value": 1,
                        "interval_unit": "MONTH",
                    },
                ],
            },
        )
        assert create_res.status_code == 201
        batch = create_res.json()
        assert batch["first_due_mode"] == "INTERVAL_AFTER_EFFECTIVE"

        # Draft schedules have NULL first_due_at / next_due_at until activated
        for s in batch["schedules"]:
            assert s["next_evaluation_due_at"] is None
            assert all(r["next_due_at"] is None for r in s["checkpoint_rules"])

        # Activate batch -> initializes independent timezone-aware first_due_at & next_due_at
        act_res = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/activate",
            headers=_auth("mgr_a"),
        )
        assert act_res.status_code == 200
        active_batch = act_res.json()
        sched_a = next(
            s for s in active_batch["schedules"] if s["asset_id"] == str(ids["asset_a"])
        )
        sched_b = next(
            s for s in active_batch["schedules"] if s["asset_id"] == str(ids["asset_b"])
        )
        assert sched_a["location_id_snapshot"] == str(ids["loc_line_1"])
        assert sched_b["location_id_snapshot"] == str(ids["loc_line_2"])

        def _ts(val: str) -> datetime:
            return datetime.fromisoformat(val.replace("Z", "+00:00")).astimezone(timezone.utc)

        # Lathe A (UTC): Jan 1 00:00Z + 1d = Jan 2 00:00Z; Lathe B (IST): Jan 1 18:30Z
        rules_a = {r["template_checkpoint_id"]: r for r in sched_a["checkpoint_rules"]}
        rules_b = {r["template_checkpoint_id"]: r for r in sched_b["checkpoint_rules"]}
        assert _ts(rules_a[str(ids["cp_daily"])]["next_due_at"]) == datetime(
            2026, 1, 2, 0, 0, tzinfo=timezone.utc
        )
        assert _ts(rules_a[str(ids["cp_weekly"])]["next_due_at"]) == datetime(
            2026, 1, 8, 0, 0, tzinfo=timezone.utc
        )
        assert _ts(rules_a[str(ids["cp_monthly"])]["next_due_at"]) == datetime(
            2026, 2, 1, 0, 0, tzinfo=timezone.utc
        )
        assert _ts(rules_b[str(ids["cp_daily"])]["next_due_at"]) == datetime(
            2026, 1, 1, 18, 30, tzinfo=timezone.utc
        )

        # Tick 1 at 2026-01-01T20:00:00Z -> ONLY Lathe B (IST) daily rule is due!
        settings = make_pm_test_settings()
        worker = PmDueEvaluatorWorker(session_factory=session_factory, settings=settings)
        t1 = datetime(2026, 1, 1, 20, 0, 0, tzinfo=timezone.utc)
        sum1 = await worker.process_cycle(evaluation_at=t1)
        assert sum1.claimed_schedules == 1
        assert sum1.occurrences_created == 1

        # Tick 2 at 2026-01-08T01:00:00Z ->
        # - Lathe A has BOTH cp_daily (due Jan 2) and cp_weekly (due Jan 8) due -> 1 GROUPED
        #   occurrence with parent due_at = MIN(Jan 2, Jan 8) = Jan 2 (DG-4)!
        # - Lathe B already has cp_daily OPEN, so ONLY cp_weekly forms a second separate
        #   occurrence on Lathe B (proving existing occurrence membership is never mutated!).
        t2 = datetime(2026, 1, 8, 1, 0, 0, tzinfo=timezone.utc)
        sum2 = await worker.process_cycle(evaluation_at=t2)
        assert sum2.claimed_schedules == 2
        assert sum2.occurrences_created == 2

        # Repeated tick at same/later instant produces ZERO duplicates (open-occurrence guard)
        sum3 = await worker.process_cycle(evaluation_at=t2 + timedelta(hours=2))
        assert sum3.occurrences_created == 0

        # Inspect occurrences via API
        occs_a = (
            await client.get(
                f"/api/v1/pm/occurrences?asset_id={ids['asset_a']}",
                headers=_auth("mgr_a"),
            )
        ).json()
        assert occs_a["total"] == 1
        occ_a_id = occs_a["items"][0]["id"]
        occ_a_detail = (
            await client.get(f"/api/v1/pm/occurrences/{occ_a_id}", headers=_auth("mgr_a"))
        ).json()
        assert occ_a_detail["occurrence_code"].startswith("PMO-")
        assert _ts(occ_a_detail["due_at"]) == datetime(
            2026, 1, 2, 0, 0, tzinfo=timezone.utc
        )  # DG-4 MIN(rule.next_due_at)
        assert occ_a_detail["checkpoint_count"] == 2
        cps_a = {r["template_checkpoint_id"]: r for r in occ_a_detail["checkpoint_rules"]}
        assert set(cps_a.keys()) == {str(ids["cp_daily"]), str(ids["cp_weekly"])}
        assert _ts(cps_a[str(ids["cp_daily"])]["rule_due_at"]) == datetime(
            2026, 1, 2, 0, 0, tzinfo=timezone.utc
        )
        assert _ts(cps_a[str(ids["cp_weekly"])]["rule_due_at"]) == datetime(
            2026, 1, 8, 0, 0, tzinfo=timezone.utc
        )
        # Verify complete 7-field Phase 2.1 snapshot preserved on membership
        assert cps_a[str(ids["cp_daily"])]["is_required_snapshot"] is True
        assert cps_a[str(ids["cp_daily"])]["photo_evidence_policy"] == "REQUIRED"
        assert cps_a[str(ids["cp_daily"])]["video_evidence_policy"] == "DISABLED"
        assert cps_a[str(ids["cp_daily"])]["document_evidence_policy"] == "OPTIONAL"
        assert cps_a[str(ids["cp_weekly"])]["video_evidence_policy"] == "REQUIRED"

        # Verify Lathe B has 2 distinct immutable occurrences (first=1 CP, second=1 CP)
        occs_b = (
            await client.get(
                f"/api/v1/pm/occurrences?asset_id={ids['asset_b']}",
                headers=_auth("mgr_a"),
            )
        ).json()
        assert occs_b["total"] == 2
        assert occs_b["items"][0]["checkpoint_count"] == 1
        assert occs_b["items"][1]["checkpoint_count"] == 1

        # Verify durable transactional pm.outbox_events staged atomically (3 PENDING events)
        # matching MaintOps EventEnvelope contract & persisted occurrence payload
        async with engine.connect() as conn:
            outbox_rows = (
                await conn.execute(
                    text(
                        "SELECT id, event_type, event_version, aggregate_type, aggregate_id, "
                        "organization_id, idempotency_key, payload, metadata, correlation_id, "
                        "status FROM pm.outbox_events ORDER BY created_at ASC;"
                    )
                )
            ).all()
            assert len(outbox_rows) == 3
            for r in outbox_rows:
                assert r[0] is not None  # event_id (UUID PK)
                assert r[1] == "pm.occurrence.created.v1"
                assert r[2] == 1
                assert r[3] == "pm_occurrence"
                assert r[4] == r[7]["occurrence_id"]
                assert str(r[5]) == str(ids["org_a"])
                assert r[6] == r[7]["idempotency_key"]
                assert r[8]["producer"] == "pm-scheduler"
                assert r[9] is not None
                assert r[10] == "PENDING"
            occ_a_evt = next(r for r in outbox_rows if r[4] == occ_a_id)
            assert occ_a_evt[7]["occurrence_code"] == occ_a_detail["occurrence_code"]
            assert occ_a_evt[7]["checkpoint_count"] == 2
            assert _ts(occ_a_evt[7]["due_at"]) == datetime(2026, 1, 2, 0, 0, tzinfo=timezone.utc)

        # Verify internal completion-based recurrence advancement (Section 12):
        # Completing occ_a (cp_daily + cp_weekly) at 2026-01-10T10:00:00Z advances ONLY
        # cp_daily (to Jan 11 10:00Z) and cp_weekly (to Jan 17 10:00Z), leaving cp_monthly
        # completely untouched (still Feb 1 00:00Z)!
        completion_ts = datetime(2026, 1, 10, 10, 0, 0, tzinfo=timezone.utc)
        async with session_factory() as s_adv:
            eval_svc = PmEvaluationService(s_adv, clock=lambda: completion_ts)
            await eval_svc.advance_rules_for_occurrence_completion(
                occurrence_id=UUID(occ_a_id),
                qualifying_completion_at_utc=completion_ts,
            )
            # Idempotent retry does not shift baselines further
            await eval_svc.advance_rules_for_occurrence_completion(
                occurrence_id=UUID(occ_a_id),
                qualifying_completion_at_utc=completion_ts + timedelta(hours=5),
            )

        sched_a_after = (
            await client.get(f"/api/v1/pm/schedules/{sched_a['id']}", headers=_auth("mgr_a"))
        ).json()
        rules_a_after = {r["template_checkpoint_id"]: r for r in sched_a_after["checkpoint_rules"]}
        assert _ts(rules_a_after[str(ids["cp_daily"])]["last_completed_at"]) == datetime(
            2026, 1, 10, 10, 0, tzinfo=timezone.utc
        )
        assert _ts(rules_a_after[str(ids["cp_daily"])]["next_due_at"]) == datetime(
            2026, 1, 11, 10, 0, tzinfo=timezone.utc
        )
        assert _ts(rules_a_after[str(ids["cp_weekly"])]["next_due_at"]) == datetime(
            2026, 1, 17, 10, 0, tzinfo=timezone.utc
        )
        assert rules_a_after[str(ids["cp_monthly"])]["last_completed_at"] is None
        assert _ts(rules_a_after[str(ids["cp_monthly"])]["next_due_at"]) == datetime(
            2026, 2, 1, 0, 0, tzinfo=timezone.utc
        )

    await engine.dispose()


@pytest.mark.anyio
async def test_concurrent_workers_db_uniqueness_rollback_and_immediate_mode(
    clean_pm_db: None,
) -> None:
    """Verify two independent workers racing on the same due schedule produce 1 occurrence,
    IMMEDIATE mode triggers promptly on next evaluator cycle, DB uniqueness constraints hold,
    and mid-transaction failure leaves zero orphan rows."""
    stub, ids = _seed_phase3_fixture()
    application, engine = _make_pm_app_with_stub(stub)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        create_res = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Immediate Activation Concurrency Batch",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-31",
                "first_due_mode": "IMMEDIATE",
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_daily"]),
                        "interval_value": 1,
                        "interval_unit": "DAY",
                    }
                ],
            },
        )
        assert create_res.status_code == 201
        batch = create_res.json()

        act_res = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/activate",
            headers=_auth("mgr_a"),
        )
        assert act_res.status_code == 200
        sched = act_res.json()["schedules"][0]
        # IMMEDIATE sets first_due_at = activated_at exact UTC instant (DG-1); no occurrence yet
        assert sched["checkpoint_rules"][0]["first_due_at"] == sched["activated_at"]
        assert sched["checkpoint_rules"][0]["next_due_at"] == sched["activated_at"]

        # Two independent workers with independent DB sessions race concurrently
        settings = make_pm_test_settings()
        worker_1 = PmDueEvaluatorWorker(session_factory, settings, worker_id="worker-1")
        worker_2 = PmDueEvaluatorWorker(session_factory, settings, worker_id="worker-2")
        eval_now = datetime.now(timezone.utc) + timedelta(seconds=5)

        s1, s2 = await asyncio.gather(
            worker_1.process_cycle(evaluation_at=eval_now),
            worker_2.process_cycle(evaluation_at=eval_now),
        )
        assert s1.occurrences_created + s2.occurrences_created == 1

        occs = (await client.get("/api/v1/pm/occurrences", headers=_auth("mgr_a"))).json()
        assert occs["total"] == 1
        occ = occs["items"][0]
        assert occ["trigger_reason"] == "IMMEDIATE_ACTIVATION"

        # Verify PostgreSQL uniqueness & partial open-occurrence index block direct duplicates
        sched_id = sched["id"]
        rule_id = sched["checkpoint_rules"][0]["id"]
        occ_id = occ["id"]

        # 1. Duplicate occurrence_key rejected
        with pytest.raises(IntegrityError):
            async with engine.begin() as conn:
                await conn.execute(
                    text(
                        "INSERT INTO pm.schedule_occurrences ("
                        "occurrence_code, organization_id, assignment_batch_id, pm_schedule_id, "
                        "asset_id, checklist_template_id, checklist_template_version_id, "
                        "checklist_template_code_snapshot, checklist_template_name_snapshot, "
                        "checklist_version_number_snapshot, assignee_type, assignee_user_id, "
                        "occurrence_key, idempotency_key, due_at, evaluated_at, timezone_snapshot"
                        ") SELECT 'PMO-999991', organization_id, assignment_batch_id, "
                        "pm_schedule_id, asset_id, checklist_template_id, "
                        "checklist_template_version_id, checklist_template_code_snapshot, "
                        "checklist_template_name_snapshot, checklist_version_number_snapshot, "
                        "assignee_type, assignee_user_id, occurrence_key, 'unique-idem-1', "
                        "due_at, evaluated_at, timezone_snapshot "
                        "FROM pm.schedule_occurrences WHERE id = :oid;"
                    ),
                    {"oid": occ_id},
                )

        # 2. Partial unique index uq_occ_cp_rules_single_open_per_rule blocks second open rule
        second_occ_id = uuid4()
        with pytest.raises(IntegrityError):
            async with engine.begin() as conn:
                await conn.execute(
                    text(
                        "INSERT INTO pm.schedule_occurrences ("
                        "id, occurrence_code, organization_id, assignment_batch_id, "
                        "pm_schedule_id, asset_id, checklist_template_id, "
                        "checklist_template_version_id, checklist_template_code_snapshot, "
                        "checklist_template_name_snapshot, checklist_version_number_snapshot, "
                        "assignee_type, assignee_user_id, occurrence_key, idempotency_key, "
                        "due_at, evaluated_at, timezone_snapshot"
                        ") SELECT :new_id, 'PMO-999992', organization_id, assignment_batch_id, "
                        "pm_schedule_id, asset_id, checklist_template_id, "
                        "checklist_template_version_id, checklist_template_code_snapshot, "
                        "checklist_template_name_snapshot, checklist_version_number_snapshot, "
                        "assignee_type, assignee_user_id, 'occ-key-2', 'idem-key-2', "
                        "due_at, evaluated_at, timezone_snapshot "
                        "FROM pm.schedule_occurrences WHERE id = :oid;"
                    ),
                    {"new_id": second_occ_id, "oid": occ_id},
                )
                await conn.execute(
                    text(
                        "INSERT INTO pm.occurrence_checkpoint_rules ("
                        "organization_id, occurrence_id, pm_schedule_id, "
                        "schedule_checkpoint_rule_id, template_group_id, template_checkpoint_id, "
                        "checkpoint_code_snapshot, group_name_snapshot, prompt_snapshot, "
                        "response_type_snapshot, is_required_snapshot, display_order, "
                        "frequency_type, interval_value, interval_unit, rule_due_at, is_open"
                        ") SELECT organization_id, :new_id, pm_schedule_id, "
                        "schedule_checkpoint_rule_id, template_group_id, template_checkpoint_id, "
                        "checkpoint_code_snapshot, group_name_snapshot, prompt_snapshot, "
                        "response_type_snapshot, is_required_snapshot, display_order, "
                        "frequency_type, interval_value, interval_unit, rule_due_at, TRUE "
                        "FROM pm.occurrence_checkpoint_rules "
                        "WHERE occurrence_id = :oid AND schedule_checkpoint_rule_id = :rid;"
                    ),
                    {"new_id": second_occ_id, "oid": occ_id, "rid": rule_id},
                )

        # Verify rollback left ZERO orphan rows for second_occ_id (both occurrence & outbox)
        async with engine.connect() as conn:
            cnt = (
                await conn.execute(
                    text("SELECT count(*) FROM pm.schedule_occurrences WHERE id = :id;"),
                    {"id": second_occ_id},
                )
            ).scalar_one()
            outbox_orphan_cnt = (
                await conn.execute(
                    text(
                        "SELECT count(*) FROM pm.outbox_events "
                        "WHERE aggregate_type = 'pm_occurrence' AND aggregate_id = :id;"
                    ),
                    {"id": str(second_occ_id)},
                )
            ).scalar_one()
            assert cnt == 0
            assert outbox_orphan_cnt == 0
            assert sched_id is not None

        # Priority B: PostgreSQL ON DELETE RESTRICT prevents deleting a parent occurrence with
        # existing immutable occurrence_checkpoint_rules membership rows!
        with pytest.raises(IntegrityError):
            async with engine.begin() as conn:
                await conn.execute(
                    text("DELETE FROM pm.schedule_occurrences WHERE id = :oid;"),
                    {"oid": occ_id},
                )
        async with engine.connect() as conn:
            rule_snap_cnt = (
                await conn.execute(
                    text(
                        "SELECT count(*) FROM pm.occurrence_checkpoint_rules "
                        "WHERE occurrence_id = :oid;"
                    ),
                    {"oid": occ_id},
                )
            ).scalar_one()
            assert rule_snap_cnt == 1

    await engine.dispose()


@pytest.mark.anyio
async def test_pause_resume_d9_catchup_calendar_rbac_and_legacy_location_backfill(
    clean_pm_db: None,
) -> None:
    """Verify D9 pause/resume single-overdue catch-up, skipped cycles, Calendar DG-7 persisted
    items, RBAC/IDOR matrix, legacy null location_id_snapshot backfill, and diagnostics."""
    stub, ids = _seed_phase3_fixture()
    application, engine = _make_pm_app_with_stub(stub)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        # Create mixed-eligibility batch (asset_a valid, asset_inactive rejected) assigned to team_1
        create_res = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "D9 Pause Resume & Calendar Batch",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TEAM",
                "assignee_team_id": str(ids["team_1"]),
                "effective_start_date": "2026-01-01",
                "asset_ids": [str(ids["asset_a"]), str(ids["asset_inactive"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_daily"]),
                        "interval_value": 1,
                        "interval_unit": "DAY",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_monthly"]),
                        "interval_value": 1,
                        "interval_unit": "MONTH",
                    },
                ],
            },
        )
        assert create_res.status_code == 201
        batch = create_res.json()

        # Draft resume -> 409
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{batch['id']}/resume", headers=_auth("mgr_a")
            )
        ).status_code == 409

        # Partial activation -> PARTIALLY_ACTIVE (asset_a ACTIVE, asset_inactive REJECTED)
        act_res = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/activate",
            headers=_auth("mgr_a"),
            json={"allow_partial_activation": True},
        )
        assert act_res.status_code == 200
        assert act_res.json()["status"] == "PARTIALLY_ACTIVE"
        sched_a = next(
            s for s in act_res.json()["schedules"] if s["asset_id"] == str(ids["asset_a"])
        )

        # Calendar BEFORE any occurrence exists -> returns persisted + projected SCHEDULED_RULE_DUE
        # items across [2026-01-01, 2026-06-01] based on each rule's configured frequency
        cal_pre = (
            await client.get(
                "/api/v1/pm/calendar",
                params={
                    "from_at": "2026-01-01T00:00:00Z",
                    "to_at": "2026-06-01T00:00:00Z",
                    "page_size": 500,
                },
                headers=_auth("mgr_a"),
            )
        ).json()
        assert cal_pre["total"] > 2
        assert all(it["item_type"] == "SCHEDULED_RULE_DUE" for it in cal_pre["items"])

        # Calendar date-range validation (>366 days rejected with 422)
        bad_range = await client.get(
            "/api/v1/pm/calendar",
            params={"from_at": "2026-01-01T00:00:00Z", "to_at": "2027-06-01T00:00:00Z"},
            headers=_auth("mgr_a"),
        )
        assert bad_range.status_code == 422

        # Pause batch -> evaluator produces ZERO occurrences even 10 days past due!
        pause_res = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/pause", headers=_auth("mgr_a")
        )
        assert pause_res.status_code == 200
        assert pause_res.json()["status"] == "PAUSED"

        worker = PmDueEvaluatorWorker(session_factory, make_pm_test_settings())
        paused_tick = await worker.process_cycle(
            evaluation_at=datetime(2026, 1, 10, 0, 0, tzinfo=timezone.utc)
        )
        assert paused_tick.claimed_schedules == 0
        assert paused_tick.occurrences_created == 0

        # Unauthorized users cannot resume (403)
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{batch['id']}/resume", headers=_auth("tech_1")
            )
        ).status_code == 403
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{batch['id']}/resume", headers=_auth("sup_line1")
            )
        ).status_code == 403

        # Resume batch -> restores PARTIALLY_ACTIVE (rejected asset stays REJECTED) and
        # creates AT MOST ONE CATCH_UP_RESUME occurrence for overdue rules + records skipped cycles
        resume_res = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/resume", headers=_auth("mgr_a")
        )
        assert resume_res.status_code == 200
        resumed = resume_res.json()
        assert resumed["status"] == "PARTIALLY_ACTIVE"
        assert resumed["resumed_at"] is not None
        by_asset = {s["asset_id"]: s["status"] for s in resumed["schedules"]}
        assert by_asset[str(ids["asset_a"])] == "ACTIVE"
        assert by_asset[str(ids["asset_inactive"])] == "REJECTED"

        # Repeated resume is idempotent -> zero duplicate catch-up occurrences
        resume_again = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/resume", headers=_auth("mgr_a")
        )
        assert resume_again.status_code == 200

        occs_after_resume = (
            await client.get("/api/v1/pm/occurrences", headers=_auth("mgr_a"))
        ).json()
        assert occs_after_resume["total"] == 1
        catchup_occ = occs_after_resume["items"][0]
        assert catchup_occ["trigger_reason"] == "CATCH_UP_RESUME"
        assert catchup_occ["checkpoint_count"] == 2  # both Jan 2 & Feb 1 are overdue by Dec 2026

        # Skipped cycles recorded in pm.schedule_skipped_cycles with reason SCHEDULE_PAUSED
        async with engine.connect() as conn:
            skipped = (
                await conn.execute(
                    text(
                        "SELECT reason, skipped_cycle_count, catchup_occurrence_id "
                        "FROM pm.schedule_skipped_cycles;"
                    )
                )
            ).all()
            assert len(skipped) == 2
            assert all(r[0] == "SCHEDULE_PAUSED" and r[1] >= 1 for r in skipped)
            assert all(str(r[2]) == catchup_occ["id"] for r in skipped)

        # Calendar now shows the catch-up OCCURRENCE (without duplicating it on the same day)
        # AND still projects upcoming recurring SCHEDULED_RULE_DUE dates for active rules
        cal_post = (
            await client.get(
                "/api/v1/pm/calendar",
                params={
                    "from_at": "2026-01-01T00:00:00Z",
                    "to_at": "2026-12-31T00:00:00Z",
                },
                headers=_auth("mgr_a"),
            )
        ).json()
        assert cal_post["total"] >= 1
        occ_items = [it for it in cal_post["items"] if it["item_type"] == "OCCURRENCE"]
        assert len(occ_items) == 1
        occ_day = occ_items[0]["due_at"][:10]
        assert not any(
            it["item_type"] == "SCHEDULED_RULE_DUE" and it["due_at"][:10] == occ_day
            for it in cal_post["items"]
        )

        # Simulate legacy schedule & occurrence with NULL location_id_snapshot ->
        # location-filtered Calendar query resolves via Core and lazily backfills!
        async with engine.begin() as conn:
            await conn.execute(
                text(
                    "UPDATE pm.pm_schedules SET location_id_snapshot = NULL WHERE id = :sid;"
                ),
                {"sid": sched_a["id"]},
            )
            await conn.execute(
                text(
                    "UPDATE pm.schedule_occurrences SET location_id_snapshot = NULL "
                    "WHERE pm_schedule_id = :sid;"
                ),
                {"sid": sched_a["id"]},
            )

        cal_by_plant = (
            await client.get(
                "/api/v1/pm/calendar",
                params={
                    "from_at": "2026-01-01T00:00:00Z",
                    "to_at": "2026-12-31T00:00:00Z",
                    "location_id": str(ids["loc_plant"]),  # parent plant matches child loc_line_1!
                },
                headers=_auth("mgr_a"),
            )
        ).json()
        assert cal_by_plant["total"] == 1
        assert cal_by_plant["items"][0]["location_id_snapshot"] == str(ids["loc_line_1"])
        assert stub.resolve_calls >= 1

        # RBAC & IDOR Matrix on Occurrences, Calendar & Diagnostics:
        occ_id = catchup_occ["id"]
        # Tech 1 (member of team_1) sees occurrence; Tech 2 (not in team_1) gets 0 / 404
        assert (
            await client.get(f"/api/v1/pm/occurrences/{occ_id}", headers=_auth("tech_1"))
        ).status_code == 200
        assert (
            await client.get(f"/api/v1/pm/occurrences/{occ_id}", headers=_auth("tech_2"))
        ).status_code == 404
        assert (
            await client.get("/api/v1/pm/occurrences", headers=_auth("tech_2"))
        ).json()["total"] == 0
        # Cross-org manager gets 404; Supervisor Line 1 sees asset_a; custom scoped role sees it
        assert (
            await client.get(f"/api/v1/pm/occurrences/{occ_id}", headers=_auth("mgr_b"))
        ).status_code == 404
        assert (
            await client.get(f"/api/v1/pm/occurrences/{occ_id}", headers=_auth("sup_line1"))
        ).status_code == 200
        assert (
            await client.get(
                f"/api/v1/pm/occurrences/{occ_id}", headers=_auth("custom_occ_scoped")
            )
        ).status_code == 200
        # User without pm.occurrences.view gets 403
        assert (
            await client.get("/api/v1/pm/occurrences", headers=_auth("no_pm_perms"))
        ).status_code == 403
        # Diagnostics requires pm.occurrences.view_scoped (Technician -> 403, Supervisor -> 200)
        assert (
            await client.get("/api/v1/pm/diagnostics/evaluator", headers=_auth("tech_1"))
        ).status_code == 403
        diag = await client.get("/api/v1/pm/diagnostics/evaluator", headers=_auth("sup_line1"))
        assert diag.status_code == 200
        assert diag.json()["open_occurrence_count"] == 1

        # Archive batch -> preserves occurrence and skipped-cycle history intact; resume -> 409
        arch = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/archive", headers=_auth("mgr_a")
        )
        assert arch.status_code == 200
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{batch['id']}/resume", headers=_auth("mgr_a")
            )
        ).status_code == 409
        assert (
            await client.get(f"/api/v1/pm/occurrences/{occ_id}", headers=_auth("mgr_a"))
        ).status_code == 200

    await engine.dispose()


@pytest.mark.anyio
async def test_migration_0004_backfills_legacy_active_schedules_and_roundtrips(
    clean_pm_db: None,
) -> None:
    """Downgrade 0004->0003, seed ACTIVE & DRAFT Phase 2.1 schedules, upgrade 0003->0004,
    verify ACTIVE gets exact baselines, DRAFT stays NULL, zero occurrences created, and
    autogenerate reports zero remove_table diffs."""
    pm_root = Path(__file__).resolve().parents[2]
    cfg = Config(str(pm_root / "alembic.ini"))
    cfg.set_main_option("script_location", str(pm_root / "migrations"))

    settings = make_pm_test_settings()
    sync_engine = create_engine(settings.sync_database_url)

    try:
        command.downgrade(cfg, "0003")
        org_id = uuid4()
        user_id = uuid4()
        tpl_id = uuid4()
        ver_id = uuid4()
        grp_id = uuid4()
        cp_id = uuid4()
        batch_id = uuid4()
        active_sched_id = uuid4()
        draft_sched_id = uuid4()
        active_rule_id = uuid4()
        draft_rule_id = uuid4()

        with sync_engine.begin() as conn:
            rev_0003 = conn.execute(
                text("SELECT version_num FROM public.alembic_version_pm;")
            ).scalar_one()
            assert rev_0003 == "0003"
            conn.execute(
                text(
                    "INSERT INTO pm.assignment_batches ("
                    "id, organization_id, batch_code, name, checklist_template_id, "
                    "checklist_template_version_id, checklist_template_code_snapshot, "
                    "checklist_template_name_snapshot, checklist_version_number_snapshot, "
                    "assignee_type, assignee_user_id, effective_start_date, status, "
                    "created_by_user_id, updated_by_user_id"
                    ") VALUES ("
                    ":id, :org_id, 'PMB-800001', 'Legacy 0003 Batch', :tpl_id, :ver_id, "
                    "'CHK-000001', 'Legacy', 1, 'TECHNICIAN', :uid, DATE '2026-01-31', 'ACTIVE', "
                    ":uid, :uid);"
                ),
                {
                    "id": batch_id,
                    "org_id": org_id,
                    "tpl_id": tpl_id,
                    "ver_id": ver_id,
                    "uid": user_id,
                },
            )
            for sid, scode, sstatus, asset_uid in (
                (active_sched_id, "PMS-800001", "ACTIVE", uuid4()),
                (draft_sched_id, "PMS-800002", "DRAFT", uuid4()),
            ):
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
                        ":id, :org_id, :bid, :scode, :aid, :tpl_id, :ver_id, 'CHK-000001', "
                        "'Legacy', 1, 'TECHNICIAN', :uid, DATE '2026-01-31', 'UTC', "
                        "'ORGANIZATION_FALLBACK', :st, :uid, :uid);"
                    ),
                    {
                        "id": sid,
                        "org_id": org_id,
                        "bid": batch_id,
                        "scode": scode,
                        "aid": asset_uid,
                        "tpl_id": tpl_id,
                        "ver_id": ver_id,
                        "uid": user_id,
                        "st": sstatus,
                    },
                )
            for rid, sid in ((active_rule_id, active_sched_id), (draft_rule_id, draft_sched_id)):
                conn.execute(
                    text(
                        "INSERT INTO pm.schedule_checkpoint_rules ("
                        "id, organization_id, pm_schedule_id, checklist_template_version_id, "
                        "template_group_id, template_checkpoint_id, checkpoint_code_snapshot, "
                        "group_name_snapshot, prompt_snapshot, response_type_snapshot, "
                        "is_required_snapshot, display_order, frequency_type, interval_value, "
                        "interval_unit, photo_evidence_policy, video_evidence_policy, "
                        "document_evidence_policy, is_active, created_by_user_id, "
                        "updated_by_user_id"
                        ") VALUES ("
                        ":rid, :org_id, :sid, :ver_id, :gid, :cid, 'CHKLIB-001', 'Cleaning', "
                        "'Check oil', 'BOOLEAN', true, 1, 'TIME_BASED', 1, 'MONTH', "
                        "'REQUIRED', 'DISABLED', 'OPTIONAL', true, :uid, :uid);"
                    ),
                    {
                        "rid": rid,
                        "org_id": org_id,
                        "sid": sid,
                        "ver_id": ver_id,
                        "gid": grp_id,
                        "cid": cp_id,
                        "uid": user_id,
                    },
                )

        # Upgrade 0003 -> head (0007)
        command.upgrade(cfg, "head")
        with sync_engine.connect() as conn:
            rev_head = conn.execute(
                text("SELECT version_num FROM public.alembic_version_pm;")
            ).scalar_one()
            assert rev_head == "0007"
            # ACTIVE schedule rule (Jan 31 + 1 MONTH in UTC -> Feb 28 00:00Z) backfilled!
            act_row = conn.execute(
                text(
                    "SELECT first_due_at, next_due_at, photo_evidence_policy "
                    "FROM pm.schedule_checkpoint_rules WHERE id = :rid;"
                ),
                {"rid": active_rule_id},
            ).one()
            assert act_row[0] == datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc)
            assert act_row[1] == datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc)
            assert act_row[2] == "REQUIRED"

            act_next_eval = conn.execute(
                text("SELECT next_evaluation_due_at FROM pm.pm_schedules WHERE id = :sid;"),
                {"sid": active_sched_id},
            ).scalar_one()
            assert act_next_eval == datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc)

            # DRAFT schedule remains untouched (NULL)
            draft_row = conn.execute(
                text(
                    "SELECT first_due_at, next_due_at "
                    "FROM pm.schedule_checkpoint_rules WHERE id = :rid;"
                ),
                {"rid": draft_rule_id},
            ).one()
            assert draft_row == (None, None)

            # Migration must NEVER fabricate occurrences or outbox rows
            occ_cnt = conn.execute(
                text("SELECT count(*) FROM pm.schedule_occurrences;")
            ).scalar_one()
            outbox_cnt = conn.execute(
                text("SELECT count(*) FROM pm.outbox_events;")
            ).scalar_one()
            assert occ_cnt == 0
            assert outbox_cnt == 0

            # Autogenerate metadata comparison reports ZERO remove_table diffs
            mc = MigrationContext.configure(
                conn,
                opts={
                    "include_schemas": True,
                    "include_name": pm_alembic_env.include_name,
                    "include_object": pm_alembic_env.include_object,
                    "version_table": "alembic_version_pm",
                    "version_table_schema": "public",
                },
            )
            diffs = autogenerate.compare_metadata(mc, PmBase.metadata)
            assert not any(
                isinstance(d, tuple) and d[0] == "remove_table" for d in diffs
            ), f"Unexpected remove_table diffs: {diffs}"

        # Clean downgrade 0004 -> 0003 and upgrade back to 0004
        command.downgrade(cfg, "0003")
        command.upgrade(cfg, "head")
    finally:
        command.upgrade(cfg, "head")
        sync_engine.dispose()


@pytest.mark.anyio
async def test_audit_resume_action_scope_isolation_for_custom_and_location_roles(
    clean_pm_db: None,
) -> None:
    """Priority Audit A: Possessing pm.assignments.resume alone MUST NOT grant ORG_SCOPED
    visibility or allow resuming unassigned or out-of-scope location batches."""
    stub, ids = _seed_phase3_fixture()
    # Custom role A: ASSIGNED_ONLY (only pm.assignments.view + pm.assignments.resume)
    stub.tokens["custom_resume_tech1"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=ids["tech_1"],
        organization_id=ids["org_a"],
        user_full_name="Tech One Resume Only",
        organization_timezone="Asia/Kolkata",
        effective_permissions=["pm.assignments.view", "pm.assignments.resume"],
        team_ids=[],
        visibility_scope="ASSIGNED_ONLY",
    )
    # Custom role B: ORG_SCOPED restricted strictly to asset_a location (plant line 1)
    stub.tokens["custom_resume_loc_a"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=uuid4(),
        organization_id=ids["org_a"],
        user_full_name="Plant Line 1 Resumer",
        organization_timezone="Asia/Kolkata",
        effective_permissions=[
            "pm.assignments.view",
            "pm.assignments.view_scoped",
            "pm.assignments.resume",
        ],
        is_globally_location_scoped=False,
        accessible_asset_ids=[ids["asset_a"]],
        visibility_scope="ORG_SCOPED",
    )

    application, engine = _make_pm_app_with_stub(stub)
    tech_2_id = stub.tokens["tech_2"].user_id
    assert tech_2_id is not None
    stub.technicians[tech_2_id] = (ids["org_a"], True, "Tech Two", None)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        # Batch 1: assigned to tech_1 on asset_a + asset_b
        b1 = (
            await client.post(
                "/api/v1/pm/assignments",
                headers=_auth("mgr_a"),
                json={
                    "name": "Resume Tech1 MultiAsset Batch",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(ids["tech_1"]),
                    "effective_start_date": "2026-12-20",
                    "asset_ids": [str(ids["asset_a"]), str(ids["asset_b"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_daily"]),
                            "interval_value": 1,
                            "interval_unit": "DAY",
                        }
                    ],
                },
            )
        ).json()
        await client.post(f"/api/v1/pm/assignments/{b1['id']}/activate", headers=_auth("mgr_a"))
        await client.post(f"/api/v1/pm/assignments/{b1['id']}/pause", headers=_auth("mgr_a"))

        # Batch 2: assigned to tech_2 ONLY on asset_b
        b2 = (
            await client.post(
                "/api/v1/pm/assignments",
                headers=_auth("mgr_a"),
                json={
                    "name": "Resume Tech2 AssetB Batch",
                    "checklist_template_version_id": str(ids["ver_pub_id"]),
                    "assignee_type": "TECHNICIAN",
                    "assignee_user_id": str(tech_2_id),
                    "effective_start_date": "2026-12-20",
                    "asset_ids": [str(ids["asset_b"])],
                    "checkpoint_rules": [
                        {
                            "template_checkpoint_id": str(ids["cp_daily"]),
                            "interval_value": 1,
                            "interval_unit": "DAY",
                        }
                    ],
                },
            )
        ).json()
        await client.post(f"/api/v1/pm/assignments/{b2['id']}/activate", headers=_auth("mgr_a"))
        await client.post(f"/api/v1/pm/assignments/{b2['id']}/pause", headers=_auth("mgr_a"))

        # 1. custom_resume_tech1 (ASSIGNED_ONLY) CANNOT list or resume b2 (tech_2's batch) -> 404
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{b2['id']}/resume",
                headers=_auth("custom_resume_tech1"),
            )
        ).status_code == 404
        listed = (
            await client.get("/api/v1/pm/assignments", headers=_auth("custom_resume_tech1"))
        ).json()
        assert [it["id"] for it in listed["items"]] == [b1["id"]]

        # 2. custom_resume_loc_a (scoped to asset_a ONLY):
        #    - CANNOT resume b2 (asset_b only -> 404)
        #    - CANNOT resume b1 (contains out-of-scope asset_b -> 403, no child schedule mutated!)
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{b2['id']}/resume",
                headers=_auth("custom_resume_loc_a"),
            )
        ).status_code == 404
        assert (
            await client.post(
                f"/api/v1/pm/assignments/{b1['id']}/resume",
                headers=_auth("custom_resume_loc_a"),
            )
        ).status_code == 403

        # Confirm b1 and both its child schedules remained PAUSED
        b1_check = (
            await client.get(f"/api/v1/pm/assignments/{b1['id']}", headers=_auth("mgr_a"))
        ).json()
        assert b1_check["status"] == "PAUSED"
        assert all(s["status"] == "PAUSED" for s in b1_check["schedules"])

        # 3. Assigned owner (custom_resume_tech1) CAN resume their own assigned batch b1 -> 200
        ok_res = await client.post(
            f"/api/v1/pm/assignments/{b1['id']}/resume",
            headers=_auth("custom_resume_tech1"),
        )
        assert ok_res.status_code == 200
        assert ok_res.json()["status"] == "ACTIVE"

    await engine.dispose()


@pytest.mark.anyio
async def test_audit_worker_skip_locked_savepoint_isolation_and_cancelled_occurrence_retention(
    clean_pm_db: None,
) -> None:
    """Verify Audit B (COMPLETED/CANCELLED/FAILED membership retention & non-advancement),
    Audit C (grid-aligned open-rule missed-cycle catch-up on repeated pause/resume), and
    Audit D (explicit FOR UPDATE SKIP LOCKED contention + rollback recovery + savepoints)."""
    from app.modules.preventive_maintenance.exceptions import RecurrenceCalculationError
    from app.modules.preventive_maintenance.repositories.occurrence_repository import (
        PmOccurrenceRepository,
    )

    stub, ids = _seed_phase3_fixture()
    application, engine = _make_pm_app_with_stub(stub)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        # Batch with 2 assets (both UTC / Asia/Kolkata -> Jan 2 & Jan 1 18:30Z due)
        create_res = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Lock Contention & Savepoint Batch",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-01-01",
                "asset_ids": [str(ids["asset_a"]), str(ids["asset_b"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_daily"]),
                        "interval_value": 1,
                        "interval_unit": "DAY",
                    }
                ],
            },
        )
        assert create_res.status_code == 201
        batch = create_res.json()
        act_res = await client.post(
            f"/api/v1/pm/assignments/{batch['id']}/activate", headers=_auth("mgr_a")
        )
        assert act_res.status_code == 200
        sched_b = next(
            s for s in act_res.json()["schedules"] if s["asset_id"] == str(ids["asset_b"])
        )
        sched_a = next(
            s for s in act_res.json()["schedules"] if s["asset_id"] == str(ids["asset_a"])
        )

        # 1. Explicit two-transaction contention + worker rollback recovery:
        #    Tx1 locks sched_b FOR UPDATE and later rolls back. While Tx1 holds the lock,
        #    worker_2 evaluates at Jan 3 12:00Z -> SKIP LOCKED skips sched_b and evaluates sched_a!
        eval_t = datetime(2026, 1, 3, 12, 0, tzinfo=timezone.utc)
        worker_2 = PmDueEvaluatorWorker(session_factory, make_pm_test_settings(), worker_id="w2")

        async with session_factory() as tx1:
            await tx1.begin()
            locked_b = await PmOccurrenceRepository(tx1).get_schedule_for_update(
                UUID(sched_b["id"])
            )
            assert locked_b is not None

            sum_contended = await worker_2.process_cycle(evaluation_at=eval_t)
            assert sum_contended.claimed_schedules == 1  # sched_a only; sched_b skipped!
            assert sum_contended.occurrences_created == 1
            await tx1.rollback()

        # After tx1 rolled back, worker_2's next cycle claims sched_b cleanly with zero loss!
        sum_recovered = await worker_2.process_cycle(evaluation_at=eval_t)
        assert sum_recovered.claimed_schedules == 1
        assert sum_recovered.occurrences_created == 1

        occs = (await client.get("/api/v1/pm/occurrences", headers=_auth("mgr_a"))).json()
        assert occs["total"] == 2
        occ_a_id = next(o["id"] for o in occs["items"] if o["asset_id"] == str(ids["asset_a"]))
        occ_b_id = next(o["id"] for o in occs["items"] if o["asset_id"] == str(ids["asset_b"]))

        # 2. Grid-aligned open-occurrence catch-up across pause/resume (Audit C):
        #    occ_a became overdue on Jan 2 00:00Z, evaluated at Jan 3 12:00Z -> 1 skipped cycle
        #    (Jan 3 00:00Z); last_missed_at is Jan 3 00:00Z (NOT Jan 3 12:00Z!).
        #    Now pause & resume at Jan 4 06:00Z -> MUST detect Jan 4 00:00Z skipped cycle!
        await client.post(f"/api/v1/pm/assignments/{batch['id']}/pause", headers=_auth("mgr_a"))
        async with session_factory() as s_resume:
            from app.integrations.core_domain.client import CoreDomainClient  # noqa: F401
            from app.modules.preventive_maintenance.repositories.assignment_repository import (
                PmAssignmentRepository,
            )
            from app.modules.preventive_maintenance.services.assignment_service import (
                PmAssignmentService,
            )

            svc = PmAssignmentService(PmAssignmentRepository(s_resume), stub)
            await svc.resume_assignment_batch(
                user_authorization="Bearer mgr_a",
                batch_id=UUID(batch["id"]),
                evaluation_at=datetime(2026, 1, 4, 6, 0, tzinfo=timezone.utc),
            )
        async with engine.connect() as conn:
            open_skips = (
                await conn.execute(
                    text(
                        "SELECT skipped_cycle_count, reason "
                        "FROM pm.schedule_skipped_cycles "
                        "WHERE pm_schedule_id = :sid AND reason = 'OPEN_OCCURRENCE_ACTIVE';"
                    ),
                    {"sid": sched_a["id"]},
                )
            ).all()
            assert len(open_skips) == 1
            assert open_skips[0][0] == 1

        # 3. Cancelled / Failed occurrence retention + non-advancement (Audit B & F)
        async with engine.begin() as conn:
            await conn.execute(
                text(
                    "UPDATE pm.schedule_occurrences "
                    "SET status = 'CANCELLED', is_open = FALSE WHERE id = :oid;"
                ),
                {"oid": occ_a_id},
            )
            await conn.execute(
                text(
                    "UPDATE pm.schedule_occurrences "
                    "SET status = 'GENERATION_FAILED', is_open = TRUE WHERE id = :oid;"
                ),
                {"oid": occ_b_id},
            )
        async with session_factory() as s_adv:
            with pytest.raises(RecurrenceCalculationError):
                await PmEvaluationService(s_adv).advance_rules_for_occurrence_completion(
                    occurrence_id=UUID(occ_a_id),
                    qualifying_completion_at_utc=datetime(2026, 1, 5, 10, 0, tzinfo=timezone.utc),
                )
        # Historical memberships remain intact for both CANCELLED and GENERATION_FAILED occurrences
        async with engine.connect() as conn:
            cnt_a = (
                await conn.execute(
                    text(
                        "SELECT count(*) FROM pm.occurrence_checkpoint_rules "
                        "WHERE occurrence_id = :oid;"
                    ),
                    {"oid": occ_a_id},
                )
            ).scalar_one()
            cnt_b = (
                await conn.execute(
                    text(
                        "SELECT count(*) FROM pm.occurrence_checkpoint_rules "
                        "WHERE occurrence_id = :oid;"
                    ),
                    {"oid": occ_b_id},
                )
            ).scalar_one()
            assert cnt_a == 1 and cnt_b == 1

    await engine.dispose()


@pytest.mark.anyio
async def test_audit_savepoint_isolates_failing_schedule_from_healthy_sibling(
    clean_pm_db: None,
) -> None:
    """Audit D: A failure inside one schedule's savepoint rolls back ONLY that schedule and
    still commits healthy sibling schedules in the same batch; next tick recovers cleanly."""
    from app.modules.preventive_maintenance.code_generator import generate_occurrence_code

    stub, ids = _seed_phase3_fixture()
    application, engine = _make_pm_app_with_stub(stub)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://pmtest"
    ) as client:
        create_res = await client.post(
            "/api/v1/pm/assignments",
            headers=_auth("mgr_a"),
            json={
                "name": "Savepoint Fault Isolation Batch",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-01-01",
                "asset_ids": [str(ids["asset_a"]), str(ids["asset_b"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_daily"]),
                        "interval_value": 1,
                        "interval_unit": "DAY",
                    }
                ],
            },
        )
        act = (
            await client.post(
                f"/api/v1/pm/assignments/{create_res.json()['id']}/activate",
                headers=_auth("mgr_a"),
            )
        ).json()
        sched_b = next(s for s in act["schedules"] if s["asset_id"] == str(ids["asset_b"]))

        # Corrupt sched_b.timezone only to force RecurrenceCalculationError on first evaluation tick
        # (sched_b has earlier UTC due Jan 1 18:30Z, so it is claimed BEFORE sched_a Jan 2 00:00Z!)
        # Give cp_daily missed cycles by evaluating at Jan 5 12:00Z
        async with engine.begin() as conn:
            await conn.execute(
                text("UPDATE pm.pm_schedules SET timezone = 'Bad/Zone' WHERE id = :sid;"),
                {"sid": sched_b["id"]},
            )

        eval_t = datetime(2026, 1, 5, 12, 0, tzinfo=timezone.utc)
        async with session_factory() as s_eval:
            summary = await PmEvaluationService(s_eval).evaluate_due_batch(
                evaluation_at=eval_t,
                batch_size=10,
            )
        assert summary.claimed_schedules == 2
        assert summary.failed_schedules == 1  # sched_b failed in savepoint
        assert summary.occurrences_created == 1  # sched_a STILL committed!

        # Verify sched_b has ZERO orphan occurrence/outbox rows while sched_a has 1
        occs_after_fail = (
            await client.get("/api/v1/pm/occurrences", headers=_auth("mgr_a"))
        ).json()
        assert occs_after_fail["total"] == 1
        assert occs_after_fail["items"][0]["asset_id"] == str(ids["asset_a"])

        # Fix sched_b timezone -> next tick recovers sched_b cleanly with 1 catchup occurrence!
        assert callable(generate_occurrence_code)
        async with engine.begin() as conn:
            await conn.execute(
                text("UPDATE pm.pm_schedules SET timezone = 'Asia/Kolkata' WHERE id = :sid;"),
                {"sid": sched_b["id"]},
            )
        async with session_factory() as s_retry:
            retry_sum = await PmEvaluationService(s_retry).evaluate_due_batch(
                evaluation_at=eval_t,
                batch_size=10,
            )
        assert retry_sum.claimed_schedules == 1
        assert retry_sum.failed_schedules == 0
        assert retry_sum.occurrences_created == 1

    await engine.dispose()
