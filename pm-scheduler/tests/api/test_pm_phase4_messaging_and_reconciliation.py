"""Phase 4 PM Scheduler Tests: Outbox Dispatch, Core Event Consumer, Reconciliation,
Retry/Reissue (OD-4.4), RBAC/IDOR, and Migration 0005 Round-Trip.

Runs exclusively against isolated ``cmms_test`` using real independent AsyncSessions.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic import autogenerate, command
from alembic.config import Config
from alembic.migration import MigrationContext
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.database.base import PmBase
from app.events.publisher import PmBrokerConnectionError
from app.integrations.core_domain.client import CoreAuthContext, CorePmWorkOrderLookupResult
from app.modules.preventive_maintenance.enums import OccurrenceStatus, OutboxStatus
from app.modules.preventive_maintenance.models.assignment import PmSchedule
from app.modules.preventive_maintenance.models.inbox import PmInboxEvent
from app.modules.preventive_maintenance.models.occurrence import (
    OccurrenceCheckpointRule,
    PmOutboxEvent,
    ScheduleOccurrence,
)
from app.modules.preventive_maintenance.services.reconciliation_service import (
    reconcile_stale_generation_requests,
)
from app.workers.core_event_consumer import PmCoreEventConsumer
from app.workers.due_evaluator import PmDueEvaluatorWorker
from app.workers.outbox_publisher import PmOutboxPublisherWorker
from tests.api.test_pm_phase2_integration import _make_pm_app_with_stub
from tests.api.test_pm_phase3_occurrences_and_calendar import (
    Phase3CoreStub,
    _seed_phase3_fixture,
)
from tests.conftest import make_pm_test_settings


class Phase4CoreStub(Phase3CoreStub):
    """Extends Phase 3 Core stub with configurable internal WO lookup responses."""

    def __init__(self) -> None:
        super().__init__()
        self.wo_lookups: dict[UUID, CorePmWorkOrderLookupResult] = {}
        self.lookup_calls: int = 0

    async def lookup_pm_work_order(
        self,
        *,
        organization_id: UUID,
        pm_occurrence_id: UUID,
    ) -> CorePmWorkOrderLookupResult:
        self.lookup_calls += 1
        return self.wo_lookups.get(pm_occurrence_id, CorePmWorkOrderLookupResult(found=False))


class FakePmPublisher:
    """In-memory publisher recording published envelopes with optional failure injection."""

    def __init__(self, *, fail_next: int = 0) -> None:
        self.published: list[tuple[UUID, str, dict[str, Any]]] = []
        self.fail_next = fail_next

    async def publish_event(
        self,
        *,
        event_id: UUID,
        event_type: str,
        payload_envelope: dict[str, Any],
        correlation_id: str | None = None,
    ) -> None:
        if self.fail_next > 0:
            self.fail_next -= 1
            raise PmBrokerConnectionError("Simulated transient RabbitMQ disconnect")
        self.published.append((event_id, event_type, payload_envelope))


def _make_core_event_body(
    *,
    event_type: str,
    org_id: UUID,
    wo_id: UUID,
    payload: dict[str, Any],
    event_id: UUID | None = None,
) -> bytes:
    envelope = {
        "event_id": str(event_id or uuid4()),
        "event_type": event_type,
        "event_version": 1,
        "occurred_at": datetime.now(timezone.utc).isoformat(),
        "producer": "main-backend",
        "aggregate_type": "work_order",
        "aggregate_id": str(wo_id),
        "organization_id": str(org_id),
        "correlation_id": f"corr-{wo_id.hex[:8]}",
        "payload": payload,
    }
    return json.dumps(envelope).encode("utf-8")


async def _create_and_evaluate_due_occurrence(
    stub: Phase4CoreStub,
    ids: dict[str, UUID],
    *,
    first_due_mode: str = "IMMEDIATE",
) -> tuple[UUID, UUID, UUID]:
    """Create & activate a 2-checkpoint batch (1 DAY + 30 DAY) and run due evaluator."""
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    app, app_engine = _make_pm_app_with_stub(stub)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://pm-test") as client:
        create_res = await client.post(
            "/api/v1/pm/assignments",
            headers={"Authorization": "Bearer mgr_a"},
            json={
                "name": "Phase 4 Press PM",
                "checklist_template_version_id": str(ids["ver_pub_id"]),
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(ids["tech_1"]),
                "effective_start_date": "2026-12-09",
                "first_due_mode": first_due_mode,
                "asset_ids": [str(ids["asset_a"])],
                "checkpoint_rules": [
                    {
                        "template_checkpoint_id": str(ids["cp_daily"]),
                        "frequency_type": "TIME_BASED",
                        "interval_value": 1,
                        "interval_unit": "DAY",
                        "photo_evidence_policy": "REQUIRED",
                    },
                    {
                        "template_checkpoint_id": str(ids["cp_monthly"]),
                        "frequency_type": "TIME_BASED",
                        "interval_value": 30,
                        "interval_unit": "DAY",
                    },
                ],
            },
        )
        assert create_res.status_code == 201, create_res.text
        batch_id = UUID(create_res.json()["id"])

        act_res = await client.post(
            f"/api/v1/pm/assignments/{batch_id}/activate",
            headers={"Authorization": "Bearer mgr_a"},
            json={},
        )
        assert act_res.status_code == 200, act_res.text
        sched_id = UUID(act_res.json()["schedules"][0]["id"])
    await app_engine.dispose()

    # Run evaluator at effective + 2 days so ONLY cp_1 (1 DAY) is due when INTERVAL_AFTER_EFFECTIVE
    # or both when IMMEDIATE
    eval_time = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
    worker = PmDueEvaluatorWorker(sf, settings, clock=lambda: eval_time)
    summary = await worker.process_cycle()
    assert summary.occurrences_created == 1

    async with sf() as session:
        occ = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.pm_schedule_id == sched_id)
            )
        ).scalar_one()
        occ_id = occ.id

    await engine.dispose()
    return batch_id, sched_id, occ_id


@pytest.mark.anyio
async def test_outbox_dispatcher_supersedes_legacy_events_publishes_commands_and_retries(
    clean_pm_db: None,
) -> None:
    """OD-4.3: DUE occurrence + legacy pm.occurrence.created.v1 -> command + SUPERSEDED."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)

    _batch_id, _sched_id, occ_id = await _create_and_evaluate_due_occurrence(
        stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
    )
    settings = make_pm_test_settings(outbox_max_retries=2)
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    # First publish attempt fails -> backoff PENDING; second succeeds -> PUBLISHED
    publisher = FakePmPublisher(fail_next=1)
    outbox_worker = PmOutboxPublisherWorker(
        sf,
        publisher,  # type: ignore[arg-type]
        settings,
        core_client=stub,  # type: ignore[arg-type]
    )

    published1 = await outbox_worker.process_cycle()
    assert published1 == 0
    assert len(publisher.published) == 0

    async with sf() as session:
        occ = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        assert occ.status == OccurrenceStatus.GENERATION_REQUESTED.value
        assert occ.generation_attempt_count == 1
        assert occ.generation_requested_at is not None

        events = list((await session.execute(select(PmOutboxEvent))).scalars().all())
        legacy = [e for e in events if e.event_type == "pm.occurrence.created.v1"]
        cmds = [e for e in events if e.event_type == "pm.work_order.create.requested.v2"]
        assert len(legacy) == 1
        assert len(cmds) == 1
        assert legacy[0].status == OutboxStatus.SUPERSEDED.value
        assert legacy[0].superseded_by_event_id == cmds[0].id
        assert cmds[0].status == OutboxStatus.PENDING.value
        assert cmds[0].attempts == 1
        assert cmds[0].payload["priority"] == "MEDIUM"
        assert cmds[0].payload["work_type"] == "PM"
        assert cmds[0].payload["assignee_type"] == "USER"
        assert cmds[0].payload["idempotency_key"] == occ.idempotency_key
        assert len(cmds[0].payload["checkpoint_rules"]) == 1

        # Move available_at to past so immediate retry picks up the backed-off event
        cmds[0].available_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        await session.commit()

    published2 = await outbox_worker.process_cycle()
    assert published2 == 1
    assert len(publisher.published) == 1
    assert publisher.published[0][1] == "pm.work_order.create.requested.v2"

    async with sf() as session:
        cmd_after = (
            await session.execute(
                select(PmOutboxEvent).where(
                    PmOutboxEvent.event_type == "pm.work_order.create.requested.v2"
                )
            )
        ).scalar_one()
        assert cmd_after.status == OutboxStatus.PUBLISHED.value
        assert cmd_after.published_at is not None

    await engine.dispose()


@pytest.mark.anyio
async def test_core_event_consumer_created_rejected_retry_verified_closed_and_inbox(
    clean_pm_db: None,
) -> None:
    """Verify full PM consumer lifecycle, selective rule advancement, inbox dedupe & retry."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)
    # Grant planner_a Phase 4 occurrence action permissions
    stub.tokens["mgr_a"].effective_permissions = [
        *stub.tokens["mgr_a"].effective_permissions,
        "pm.occurrences.retry_generation",
        "pm.occurrences.reissue",
    ]

    batch_id, sched_id, occ_id = await _create_and_evaluate_due_occurrence(
        stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
    )
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = PmCoreEventConsumer(sf, settings=settings)

    async with sf() as session:
        occ = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        orig_idem = occ.idempotency_key
        sched_before = (
            await session.execute(
                select(PmSchedule)
                .options(selectinload(PmSchedule.checkpoint_rules))
                .where(PmSchedule.id == sched_id)
            )
        ).scalar_one()
        rules_before = {
            r.template_checkpoint_id: r.next_due_at for r in sched_before.checkpoint_rules
        }

    # 1. Core rejects generation -> GENERATION_FAILED (keeps is_open=True & original key)
    rej_body = _make_core_event_body(
        event_type="work_order.pm_generation_rejected.v1",
        org_id=ids["org_a"],
        wo_id=occ_id,
        payload={
            "organization_id": str(ids["org_a"]),
            "pm_occurrence_id": str(occ_id),
            "pm_schedule_id": str(sched_id),
            "pm_assignment_batch_id": str(batch_id),
            "idempotency_key": orig_idem,
            "error_code": "ASSET_INACTIVE",
            "reason": "Asset temporarily inactive",
            "rejected_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    assert (
        await consumer.process_raw_message(
            rej_body, routing_key="work_order.pm_generation_rejected.v1"
        )
        == "ACK"
    )

    # 2. Authorized manual retry preserves occurrence ID & original idempotency_key
    app, app_engine = _make_pm_app_with_stub(stub)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://pm-test") as client:
        retry_res = await client.post(
            f"/api/v1/pm/occurrences/{occ_id}/retry-generation",
            headers={"Authorization": "Bearer mgr_a"},
            json={"reason": "Asset reactivated"},
        )
        assert retry_res.status_code == 200, retry_res.text
        assert retry_res.json()["status"] == "GENERATION_REQUESTED"
        assert retry_res.json()["idempotency_key"] == orig_idem
        assert retry_res.json()["generation_attempt_count"] == 1

        # Tech without pm.occurrences.retry_generation gets 403
        unauth_retry = await client.post(
            f"/api/v1/pm/occurrences/{occ_id}/retry-generation",
            headers={"Authorization": "Bearer tech_1"},
        )
        assert unauth_retry.status_code == 403
    await app_engine.dispose()

    # 3. Core confirms Work Order created -> GENERATED
    wo_id = uuid4()
    created_event_id = uuid4()
    created_body = _make_core_event_body(
        event_id=created_event_id,
        event_type="work_order.pm_created.v1",
        org_id=ids["org_a"],
        wo_id=wo_id,
        payload={
            "organization_id": str(ids["org_a"]),
            "work_order_id": str(wo_id),
            "work_order_number": "WO-000001",
            "work_order_status": "ASSIGNED",
            "requires_verification": True,
            "pm_occurrence_id": str(occ_id),
            "pm_schedule_id": str(sched_id),
            "pm_assignment_batch_id": str(batch_id),
            "idempotency_key": orig_idem,
            "asset_id": str(ids["asset_a"]),
            "created_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    assert (
        await consumer.process_raw_message(created_body, routing_key="work_order.pm_created.v1")
        == "ACK"
    )
    # Exact duplicate -> ACK; tampered duplicate with same event_id -> DLQ
    assert (
        await consumer.process_raw_message(created_body, routing_key="work_order.pm_created.v1")
        == "ACK"
    )
    tampered = json.loads(created_body.decode("utf-8"))
    tampered["payload"]["work_order_number"] = "WO-999999"
    assert (
        await consumer.process_raw_message(
            json.dumps(tampered).encode("utf-8"), routing_key="work_order.pm_created.v1"
        )
        == "DLQ"
    )

    # 4. Mismatched work_order_id on verified -> DLQ (no advancement!)
    bad_ver_body = _make_core_event_body(
        event_type="work_order.pm_verified.v1",
        org_id=ids["org_a"],
        wo_id=uuid4(),
        payload={
            "organization_id": str(ids["org_a"]),
            "work_order_id": str(uuid4()),
            "work_order_number": "WO-WRONG",
            "pm_occurrence_id": str(occ_id),
            "pm_schedule_id": str(sched_id),
            "pm_assignment_batch_id": str(batch_id),
            "asset_id": str(ids["asset_a"]),
            "requires_verification": True,
            "verified_at": datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc).isoformat(),
        },
    )
    assert (
        await consumer.process_raw_message(bad_ver_body, routing_key="work_order.pm_verified.v1")
        == "DLQ"
    )

    # 5. Valid work_order.pm_verified.v1 advances ONLY cp_1 (not cp_2!)
    verified_at = datetime(2026, 12, 12, 10, 0, tzinfo=timezone.utc)
    ver_body = _make_core_event_body(
        event_type="work_order.pm_verified.v1",
        org_id=ids["org_a"],
        wo_id=wo_id,
        payload={
            "organization_id": str(ids["org_a"]),
            "work_order_id": str(wo_id),
            "work_order_number": "WO-000001",
            "pm_occurrence_id": str(occ_id),
            "pm_schedule_id": str(sched_id),
            "pm_assignment_batch_id": str(batch_id),
            "asset_id": str(ids["asset_a"]),
            "requires_verification": True,
            "verified_at": verified_at.isoformat(),
        },
    )
    assert (
        await consumer.process_raw_message(ver_body, routing_key="work_order.pm_verified.v1")
        == "ACK"
    )

    async with sf() as session:
        occ_after = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        assert occ_after.status == OccurrenceStatus.COMPLETED.value
        assert occ_after.is_open is False
        assert occ_after.work_order_id == wo_id

        sched_after = (
            await session.execute(
                select(PmSchedule)
                .options(selectinload(PmSchedule.checkpoint_rules))
                .where(PmSchedule.id == sched_id)
            )
        ).scalar_one()
        by_cp = {r.template_checkpoint_id: r for r in sched_after.checkpoint_rules}
        # cp_1 advanced from verified_at (+1 day); cp_2 UNTOUCHED!
        assert by_cp[ids["cp_daily"]].last_completed_at == verified_at
        assert by_cp[ids["cp_daily"]].next_due_at != rules_before[ids["cp_daily"]]
        assert by_cp[ids["cp_monthly"]].last_completed_at is None
        assert by_cp[ids["cp_monthly"]].next_due_at == rules_before[ids["cp_monthly"]]

        inbox_count = len((await session.execute(select(PmInboxEvent))).scalars().all())
        assert inbox_count == 3  # rejected + created + verified

    await engine.dispose()


@pytest.mark.anyio
async def test_od44_cancellation_holds_obligation_and_reissue_creates_replacement(
    clean_pm_db: None,
) -> None:
    """OD-4.4 Option C Hybrid: CANCELLED holds rule open, blocks evaluator, REISSUE once."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)
    stub.tokens["mgr_a"].effective_permissions = [
        *stub.tokens["mgr_a"].effective_permissions,
        "pm.occurrences.retry_generation",
        "pm.occurrences.reissue",
    ]
    # Custom ASSIGNED_ONLY user with pm.occurrences.reissue (cannot reissue unassigned occurrence)
    stub.tokens["other_assigned_only"] = CoreAuthContext(
        authorized=True,
        status_code=200,
        user_id=stub.tokens["tech_2"].user_id,
        organization_id=ids["org_a"],
        user_full_name="Tech Two Reissue Only",
        organization_timezone="Asia/Kolkata",
        effective_permissions=["pm.occurrences.reissue"],
        team_ids=[],
        is_globally_location_scoped=True,
        visibility_scope="ASSIGNED_ONLY",
        accessible_asset_ids=None,
    )

    batch_id, sched_id, occ_id = await _create_and_evaluate_due_occurrence(
        stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
    )
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = PmCoreEventConsumer(sf, settings=settings)

    wo_id = uuid4()
    cancel_body = _make_core_event_body(
        event_type="work_order.pm_cancelled.v1",
        org_id=ids["org_a"],
        wo_id=wo_id,
        payload={
            "organization_id": str(ids["org_a"]),
            "work_order_id": str(wo_id),
            "work_order_number": "WO-000010",
            "pm_occurrence_id": str(occ_id),
            "pm_schedule_id": str(sched_id),
            "pm_assignment_batch_id": str(batch_id),
            "asset_id": str(ids["asset_a"]),
            "cancelled_at": datetime(2026, 12, 12, 8, 0, tzinfo=timezone.utc).isoformat(),
            "cancellation_reason": "Line stopped for overhaul",
        },
    )
    assert (
        await consumer.process_raw_message(cancel_body, routing_key="work_order.pm_cancelled.v1")
        == "ACK"
    )

    # Evaluator MUST NOT create another occurrence for the held rule
    eval_worker = PmDueEvaluatorWorker(
        sf, settings, clock=lambda: datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
    )
    eval_summary = await eval_worker.process_cycle()
    assert eval_summary.occurrences_created == 0

    async with sf() as session:
        cancelled_occ = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        assert cancelled_occ.status == OccurrenceStatus.CANCELLED.value
        assert cancelled_occ.is_open is False
        assert cancelled_occ.cancellation_reason == "Line stopped for overhaul"
        orig_idem = cancelled_occ.idempotency_key
        held_rules = list(
            (
                await session.execute(
                    select(OccurrenceCheckpointRule).where(
                        OccurrenceCheckpointRule.occurrence_id == occ_id
                    )
                )
            )
            .scalars()
            .all()
        )
        assert len(held_rules) == 1
        assert held_rules[0].is_open is True

    app, app_engine = _make_pm_app_with_stub(stub)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://pm-test") as client:
        # Diagnostics reflects cancelled_held_count == 1
        diag = await client.get(
            "/api/v1/pm/diagnostics/evaluator",
            headers={"Authorization": "Bearer mgr_a"},
        )
        assert diag.status_code == 200
        assert diag.json()["cancelled_held_count"] == 1

        # Unassigned custom role with pm.occurrences.reissue gets IDOR-safe 404
        unassigned_res = await client.post(
            f"/api/v1/pm/occurrences/{occ_id}/reissue",
            headers={"Authorization": "Bearer other_assigned_only"},
        )
        assert unassigned_res.status_code == 404

        # Authorized planner reissues replacement occurrence
        reissue_res = await client.post(
            f"/api/v1/pm/occurrences/{occ_id}/reissue",
            headers={"Authorization": "Bearer mgr_a"},
            json={"reason": "Line resumed; execute PM"},
        )
        assert reissue_res.status_code == 201, reissue_res.text
        rep = reissue_res.json()
        assert UUID(rep["id"]) != occ_id
        assert rep["reissued_from_occurrence_id"] == str(occ_id)
        assert rep["trigger_reason"] == "REISSUED"
        assert rep["status"] == "GENERATION_REQUESTED"
        assert rep["idempotency_key"] != orig_idem
        assert len(rep["checkpoint_rules"]) == 1
        assert rep["checkpoint_rules"][0]["is_open"] is True

        # Second reissue attempt MUST fail with 409 Conflict
        dup_reissue = await client.post(
            f"/api/v1/pm/occurrences/{occ_id}/reissue",
            headers={"Authorization": "Bearer mgr_a"},
        )
        assert dup_reissue.status_code == 409
    await app_engine.dispose()

    # Verify old cancelled occurrence preserved with old rules closed & last_completed_at untouched
    async with sf() as session:
        old_rules = list(
            (
                await session.execute(
                    select(OccurrenceCheckpointRule).where(
                        OccurrenceCheckpointRule.occurrence_id == occ_id
                    )
                )
            )
            .scalars()
            .all()
        )
        assert all(r.is_open is False for r in old_rules)
        sched = (
            await session.execute(
                select(PmSchedule)
                .options(selectinload(PmSchedule.checkpoint_rules))
                .where(PmSchedule.id == sched_id)
            )
        ).scalar_one()
        assert all(r.last_completed_at is None for r in sched.checkpoint_rules)

    await engine.dispose()


@pytest.mark.anyio
async def test_stale_reconciliation_heals_found_and_requeues_missing_work_orders(
    clean_pm_db: None,
) -> None:
    """Reconciliation heals stale GENERATION_REQUESTED occurrences via Core lookup API."""
    stub_base, ids = _seed_phase3_fixture()
    stub = Phase4CoreStub()
    stub.__dict__.update(stub_base.__dict__)

    _batch_id, _sched_id, occ_id = await _create_and_evaluate_due_occurrence(
        stub, ids, first_due_mode="INTERVAL_AFTER_EFFECTIVE"
    )
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    # Transition to stale GENERATION_REQUESTED (10 minutes ago)
    stale_ts = datetime.now(timezone.utc) - timedelta(minutes=10)
    async with sf() as session:
        occ = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        occ.status = OccurrenceStatus.GENERATION_REQUESTED.value
        occ.generation_attempt_count = 1
        occ.generation_requested_at = stale_ts
        orig_idem = occ.idempotency_key
        await session.commit()

    # Case A: Core lookup reports found=False -> re-stages command with SAME idempotency_key
    summary_missing = await reconcile_stale_generation_requests(
        sf,
        core_client=stub,  # type: ignore[arg-type]
        stale_after_seconds=300,
    )
    assert summary_missing.checked_count == 1
    assert summary_missing.requeued_count == 1
    assert stub.lookup_calls == 1

    async with sf() as session:
        occ = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        assert occ.generation_attempt_count == 2
        assert occ.last_reconciled_at is not None
        cmd = (
            await session.execute(
                select(PmOutboxEvent).where(
                    PmOutboxEvent.event_type == "pm.work_order.create.requested.v2",
                    PmOutboxEvent.aggregate_id == str(occ_id),
                )
            )
        ).scalar_one()
        assert cmd.payload["idempotency_key"] == orig_idem
        # Make stale again and configure Core stub to return found=True (CLOSED milestone)
        occ.generation_requested_at = stale_ts
        await session.commit()

    healed_wo_id = uuid4()
    closed_at = datetime(2026, 12, 13, 14, 0, tzinfo=timezone.utc)
    stub.wo_lookups[occ_id] = CorePmWorkOrderLookupResult(
        found=True,
        work_order_id=healed_wo_id,
        work_order_number="WO-000077",
        status="CLOSED",
        requires_verification=False,
        closed_at=closed_at,
        qualifying_milestone_reached="CLOSED",
    )

    summary_healed = await reconcile_stale_generation_requests(
        sf,
        core_client=stub,  # type: ignore[arg-type]
        stale_after_seconds=300,
    )
    assert summary_healed.checked_count == 1
    assert summary_healed.healed_completed_count == 1

    async with sf() as session:
        occ_final = (
            await session.execute(
                select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id)
            )
        ).scalar_one()
        assert occ_final.status == OccurrenceStatus.COMPLETED.value
        assert occ_final.work_order_id == healed_wo_id
        assert occ_final.completed_at == closed_at

    await engine.dispose()


@pytest.mark.anyio
async def test_pm_migration_0005_roundtrip_and_metadata_parity(
    clean_pm_db: None,
) -> None:
    """Verify PM migration 0005 -> 0004 -> 0005 round-trip and zero schema metadata drift."""
    cfg = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[2] / "migrations"))
    settings = make_pm_test_settings()
    sync_engine = create_engine(settings.sync_database_url)

    try:
        command.downgrade(cfg, "0004")
        with sync_engine.connect() as conn:
            assert (
                conn.execute(
                    text("SELECT version_num FROM public.alembic_version_pm;")
                ).scalar_one()
                == "0004"
            )
            inbox_tbl = conn.execute(
                text(
                    "SELECT count(*) FROM information_schema.tables "
                    "WHERE table_schema = 'pm' AND table_name = 'inbox_events';"
                )
            ).scalar_one()
            assert inbox_tbl == 0

        command.upgrade(cfg, "head")
        with sync_engine.connect() as conn:
            assert (
                conn.execute(
                    text("SELECT version_num FROM public.alembic_version_pm;")
                ).scalar_one()
                == "0007"
            )
            mc = MigrationContext.configure(
                conn,
                opts={
                    "include_schemas": True,
                    "include_object": lambda obj, name, type_, reflected, cmp: (
                        getattr(obj, "schema", None) == "pm" and name != "alembic_version"
                    ),
                },
            )
            diffs = autogenerate.compare_metadata(mc, PmBase.metadata)
            assert diffs == [], f"Unexpected PM Phase 4 metadata diffs: {diffs}"
    finally:
        command.upgrade(cfg, "head")
        sync_engine.dispose()
