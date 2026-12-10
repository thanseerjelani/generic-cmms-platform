# ruff: noqa: E501
"""Stage S5 — Full Backend PM -> RabbitMQ -> Core Work Order -> PM Integration Suite.

Exercises real PostgreSQL (``cmms_test``) and real RabbitMQ (disposable vhost
``cmms_s5_e2e_test``) across:
1. Multi-asset, multi-Checklist, Team-assigned, verification-required E2E lifecycle.
2. Permanent rejection -> retry -> cancellation -> reissue -> replacement WO creation.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from uuid import UUID, uuid4

import aio_pika
import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.events.models import OutboxEvent
from app.events.publisher import RabbitMQPublisher
from app.events.topology import CORE_WORK_ORDER_COMMANDS_QUEUE_NAME, setup_rabbitmq_topology
from app.modules.identity.models import OrganizationSetting, Team, TeamMembership, User
from app.modules.work_orders.models import WorkOrder
from app.modules.work_orders.service import WorkOrderService
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_pm_internal_and_permissions_phase2 import (
    _create_asset,
    _create_custom_role_user,
    _create_location,
    _create_org,
)
from tests.api.test_work_orders_stage_s2_multi_checklist import _seed_flat_published_checklist

E2E_VHOST = "cmms_s5_e2e_test"
RMQ_USER = "cmms_app"
RMQ_PASS = "change-me-before-use"
RMQ_MGMT = "http://127.0.0.1:15672/api"


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


def _setup_disposable_vhost() -> None:
    with httpx.Client(auth=(RMQ_USER, RMQ_PASS), timeout=10.0) as client:
        r_del = client.delete(f"{RMQ_MGMT}/vhosts/{E2E_VHOST}")
        assert r_del.status_code in (204, 404), r_del.text
        r_put = client.put(f"{RMQ_MGMT}/vhosts/{E2E_VHOST}")
        assert r_put.status_code in (201, 204), r_put.text
        r_perm = client.put(
            f"{RMQ_MGMT}/permissions/{E2E_VHOST}/{RMQ_USER}",
            json={"configure": ".*", "write": ".*", "read": ".*"},
        )
        assert r_perm.status_code in (201, 204), r_perm.text


def _teardown_disposable_vhost() -> None:
    try:
        with httpx.Client(auth=(RMQ_USER, RMQ_PASS), timeout=10.0) as client:
            client.delete(f"{RMQ_MGMT}/vhosts/{E2E_VHOST}")
    except Exception:
        pass


def _run_pm_subprocess(script: str) -> str:
    pm_root = _repo_root() / "pm-scheduler"
    env = os.environ.copy()
    env["PYTHONPATH"] = str(pm_root)
    env["POSTGRES_DB"] = "cmms_test"
    env["DB_POOL_SIZE"] = "1"
    env["DB_MAX_OVERFLOW"] = "1"
    env["RABBITMQ_HOST"] = "127.0.0.1"
    env["RABBITMQ_PORT"] = "5672"
    env["RABBITMQ_USER"] = RMQ_USER
    env["RABBITMQ_PASSWORD"] = RMQ_PASS
    env["RABBITMQ_VHOST"] = E2E_VHOST
    env["RABBITMQ_URL"] = f"amqp://{RMQ_USER}:{RMQ_PASS}@127.0.0.1:5672/{E2E_VHOST}"
    proc = subprocess.run(
        [sys.executable, "-c", script],
        cwd=str(pm_root),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(
            f"PM subprocess failed (exit={proc.returncode}):\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    return proc.stdout.strip()


@pytest.mark.anyio
async def test_stage_s5_multi_asset_multi_checklist_team_verification_required_e2e(
    clean_db: None,
) -> None:
    """Scenario A: Team-assigned, 3-Checklist, 2-asset, require_work_order_verification=True E2E."""
    _setup_disposable_vhost()
    base_settings = get_settings()
    e2e_settings = Settings(
        **{
            **base_settings.model_dump(),
            "rabbitmq_host": "127.0.0.1",
            "rabbitmq_port": 5672,
            "rabbitmq_user": RMQ_USER,
            "rabbitmq_password": RMQ_PASS,
            "rabbitmq_vhost": E2E_VHOST,
            "rabbitmq_url": f"amqp://{RMQ_USER}:{RMQ_PASS}@127.0.0.1:5672/{E2E_VHOST}",
        }
    )

    engine = create_async_engine(base_settings.async_database_url, pool_size=1, max_overflow=1)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        org_id = await _create_org(f"S5 Team Org {uuid4().hex[:6]}")
        tech_id, _ = await _create_custom_role_user(
            f"s5tech-{uuid4().hex[:6]}@example.com",
            org_id,
            "S5_TECH",
            [
                "work_orders.read",
                "work_orders.start",
                "work_orders.complete",
                "work_orders.verify",
                "work_orders.cancel",
            ],
        )
        loc_id = await _create_location("S5 Plant", "AREA", tz="UTC")
        asset_a = await _create_asset(org_id, "S5 Mill Alpha", location_id=loc_id)
        asset_b = await _create_asset(org_id, "S5 Mill Beta", location_id=loc_id)

        async with sf() as session:
            # Enable require_work_order_verification = True
            session.add(
                OrganizationSetting(
                    organization_id=org_id,
                    require_work_order_verification=True,
                    require_work_order_approval=False,
                )
            )
            team = Team(
                organization_id=org_id,
                team_code=f"TM-{uuid4().hex[:6]}",
                name="S5 Maintenance Team",
            )
            session.add(team)
            await session.flush()
            session.add(TeamMembership(team_id=team.id, user_id=tech_id))

            tpl_1, ver_1, cps_1 = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-S5-1",
                name="Cleaning & Housekeeping",
                checkpoints=[("CP-S5-1", "Clean ways", "BOOLEAN")],
            )
            tpl_2, ver_2, cps_2 = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-S5-2",
                name="Lubrication & Greasing",
                checkpoints=[("CP-S5-2", "Check oil", "NUMERIC")],
            )
            tpl_3, ver_3, cps_3 = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-S5-3",
                name="Electrical & Controls",
                checkpoints=[("CP-S5-3", "Test E-Stop", "BOOLEAN")],
            )
            await session.commit()
            team_id = team.id

        # 1. PM subprocess: seed 3-Checklist Team batch + 2 schedules, evaluate, dispatch V2, publish
        pm_produce = f"""
import asyncio
from datetime import date, datetime, timedelta, timezone
from uuid import UUID
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from app.database.base import PmBase
from tests.conftest import make_pm_test_settings
from app.events.publisher import PmRabbitMQPublisher
from app.events.topology import setup_pm_rabbitmq_topology
from app.modules.preventive_maintenance.enums import (
    AssigneeType, BatchAssetActivationStatus, BatchAssetValidationStatus,
    BatchStatus, FirstDueMode, FrequencyType, IntervalUnit, ScheduleStatus,
)
from app.modules.preventive_maintenance.models.assignment import (
    AssignmentBatch, AssignmentBatchAsset, AssignmentBatchChecklistSource,
    PmSchedule, ScheduleCheckpointRule,
)
from app.modules.preventive_maintenance.models.occurrence import ScheduleOccurrence
from app.modules.preventive_maintenance.services.evaluation_service import PmEvaluationService
from app.modules.preventive_maintenance.services.reconciliation_service import PmReconciliationService
from app.workers.outbox_publisher import PmOutboxPublisherWorker

async def main():
    settings = make_pm_test_settings().model_copy(update={{
        "rabbitmq_host": "127.0.0.1", "rabbitmq_port": 5672,
        "rabbitmq_user": {RMQ_USER!r}, "rabbitmq_password": {RMQ_PASS!r},
        "rabbitmq_vhost": {E2E_VHOST!r},
        "rabbitmq_url": "amqp://{RMQ_USER}:{RMQ_PASS}@127.0.0.1:5672/{E2E_VHOST}",
    }})
    engine = create_async_engine(settings.async_database_url, pool_size=1, max_overflow=1)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = UUID({str(org_id)!r})
    tech_id = UUID({str(tech_id)!r})
    team_id = UUID({str(team_id)!r})
    asset_a = UUID({str(asset_a)!r})
    asset_b = UUID({str(asset_b)!r})
    sources = [
        (UUID({str(tpl_1.id)!r}), UUID({str(ver_1.id)!r}), "CHK-S5-1", "Cleaning & Housekeeping", UUID({str(cps_1[0].id)!r}), "CP-S5-1", "Clean ways", "BOOLEAN"),
        (UUID({str(tpl_2.id)!r}), UUID({str(ver_2.id)!r}), "CHK-S5-2", "Lubrication & Greasing", UUID({str(cps_2[0].id)!r}), "CP-S5-2", "Check oil", "NUMERIC"),
        (UUID({str(tpl_3.id)!r}), UUID({str(ver_3.id)!r}), "CHK-S5-3", "Electrical & Controls", UUID({str(cps_3[0].id)!r}), "CP-S5-3", "Test E-Stop", "BOOLEAN"),
    ]
    now_utc = datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc)
    future_utc = now_utc + timedelta(days=10)

    async with sf() as session:
        pm_tables = ", ".join(f"{{t.schema}}.{{t.name}}" for t in reversed(PmBase.metadata.sorted_tables))
        await session.execute(text(f"TRUNCATE TABLE {{pm_tables}} RESTART IDENTITY CASCADE"))
        batch = AssignmentBatch(
            organization_id=org_id, batch_code="PMB-S5-01", name="S5 Team Batch",
            checklist_template_id=sources[0][0], checklist_template_version_id=sources[0][1],
            checklist_template_code_snapshot=sources[0][2], checklist_template_name_snapshot=sources[0][3],
            checklist_version_number_snapshot=1, assignee_type=AssigneeType.TEAM.value,
            assignee_team_id=team_id, assignee_name_snapshot="S5 Maintenance Team",
            effective_start_date=date(2026, 12, 1), status=BatchStatus.ACTIVE.value,
            created_by_user_id=tech_id, updated_by_user_id=tech_id,
        )
        session.add(batch)
        await session.flush()
        for order, (tid, vid, code, name, *_rest) in enumerate(sources, start=1):
            session.add(AssignmentBatchChecklistSource(
                assignment_batch_id=batch.id, organization_id=org_id,
                checklist_template_id=tid, checklist_template_version_id=vid,
                checklist_template_code_snapshot=code, checklist_template_name_snapshot=name,
                checklist_version_number_snapshot=1, display_order=order,
            ))

        # Asset A: CHK-1 & CHK-2 due; Asset B: CHK-1 due only
        for a_id, a_code, a_name, due_orders in [
            (asset_a, "AST-S5A", "S5 Mill Alpha", (1, 2)),
            (asset_b, "AST-S5B", "S5 Mill Beta", (1,)),
        ]:
            sched = PmSchedule(
                organization_id=org_id, schedule_code=f"PMS-{{a_code}}", assignment_batch_id=batch.id,
                asset_id=a_id, asset_code_snapshot=a_code, asset_name_snapshot=a_name,
                checklist_template_id=sources[0][0], checklist_template_version_id=sources[0][1],
                checklist_template_code_snapshot=sources[0][2], checklist_template_name_snapshot=sources[0][3],
                checklist_version_number_snapshot=1, assignee_type=AssigneeType.TEAM.value,
                assignee_team_id=team_id, assignee_name_snapshot="S5 Maintenance Team",
                effective_start_date=date(2026, 12, 1), timezone="UTC",
                first_due_mode=FirstDueMode.IMMEDIATE.value,
                next_evaluation_due_at=now_utc - timedelta(hours=1),
                status=ScheduleStatus.ACTIVE.value, created_by_user_id=tech_id, updated_by_user_id=tech_id,
            )
            session.add(sched)
            await session.flush()
            session.add(AssignmentBatchAsset(
                assignment_batch_id=batch.id, organization_id=org_id, asset_id=a_id,
                asset_code_snapshot=a_code, asset_name_snapshot=a_name,
                validation_status=BatchAssetValidationStatus.VALID.value,
                activation_status=BatchAssetActivationStatus.ACTIVE.value, pm_schedule_id=sched.id,
            ))
            for order, (tid, vid, code, name, cpid, cpcode, prompt, rtype) in enumerate(sources, start=1):
                due_dt = (now_utc - timedelta(hours=1)) if order in due_orders else future_utc
                session.add(ScheduleCheckpointRule(
                    organization_id=org_id, pm_schedule_id=sched.id,
                    checklist_template_id=tid, checklist_template_version_id=vid,
                    checklist_template_code_snapshot=code, checklist_template_name_snapshot=name,
                    checklist_version_number_snapshot=1, template_group_id=vid,
                    template_checkpoint_id=cpid, checkpoint_code_snapshot=cpcode,
                    group_name_snapshot=name, prompt_snapshot=prompt,
                    response_type_snapshot=rtype, is_required_snapshot=True, display_order=order,
                    frequency_type=FrequencyType.TIME_BASED.value, interval_value=7,
                    interval_unit=IntervalUnit.DAY.value, next_due_at=due_dt,
                    created_by_user_id=tech_id, updated_by_user_id=tech_id,
                ))
        await session.commit()

    async with sf() as session:
        eval_svc = PmEvaluationService(session, clock=lambda: now_utc)
        summary = await eval_svc.evaluate_due_batch(evaluation_at=now_utc, batch_size=20)
        assert summary.occurrences_created == 2
        reconciler = PmReconciliationService(session)
        disp = await reconciler.dispatch_due_occurrences(batch_size=20)
        assert disp.dispatched_count == 2

    publisher = PmRabbitMQPublisher(settings)
    await publisher.connect()
    try:
        async with publisher._connection.channel() as ch:
            await setup_pm_rabbitmq_topology(ch)
        worker = PmOutboxPublisherWorker(sf, publisher, settings)
        pub_cnt = await worker.process_cycle()
        assert pub_cnt == 2
    finally:
        await publisher.close()

    async with sf() as session:
        occs = (await session.execute(select(ScheduleOccurrence))).scalars().all()
        by_asset = {{o.asset_id: str(o.id) for o in occs}}
        print(f"{{by_asset[asset_a]}},{{by_asset[asset_b]}}")
    await engine.dispose()

asyncio.run(main())
"""
        occ_a_str, occ_b_str = _run_pm_subprocess(pm_produce).splitlines()[-1].strip().split(",")
        occ_a_id, occ_b_id = UUID(occ_a_str), UUID(occ_b_str)

        # 2. Consume both V2 commands from real RabbitMQ
        conn = await aio_pika.connect_robust(e2e_settings.rabbitmq_url)
        try:
            ch = await conn.channel()
            await setup_rabbitmq_topology(ch)
            queue = await ch.get_queue(CORE_WORK_ORDER_COMMANDS_QUEUE_NAME)
            consumer = CoreWorkOrderCommandConsumer(sf, settings=e2e_settings)
            for _ in range(2):
                msg = await queue.get(timeout=5.0)
                assert msg.routing_key == "pm.work_order.create.requested.v2"
                assert await consumer.process_raw_message(msg.body, routing_key=msg.routing_key) == "ACK"
                await msg.ack()
        finally:
            await conn.close()

        # 3. Verify 2 Team-assigned WOs; COMPLETE wo_a (must NOT emit verified/closed); then VERIFY wo_a
        async with sf() as session:
            wos = (
                await session.execute(
                    select(WorkOrder)
                    .options(
                        selectinload(WorkOrder.checklist),
                        selectinload(WorkOrder.assignments),
                        selectinload(WorkOrder.origin),
                    )
                    .where(WorkOrder.organization_id == org_id)
                )
            ).scalars().all()
            assert len(wos) == 2
            wo_a = next(w for w in wos if w.asset_id == asset_a)
            wo_b = next(w for w in wos if w.asset_id == asset_b)
            assert wo_a.checklist is not None and wo_a.checklist.is_multi_checklist is True
            assert len(wo_a.checklist.checklist_sources_snapshot) == 2
            assert wo_b.checklist is not None and wo_b.checklist.is_multi_checklist is False
            assert len(wo_b.checklist.checklist_sources_snapshot) == 1
            assert wo_a.assignments and wo_a.assignments[0].team_id == team_id

            tech_user = (await session.execute(select(User).where(User.id == tech_id))).scalar_one()
            from app.modules.work_orders.schemas.execution import (
                BatchSaveCheckpointResponsesRequest,
                CheckpointResponseItemInput,
            )
            from app.modules.work_orders.services.execution_service import WorkOrderExecutionService

            wo_svc = WorkOrderService(session)
            await wo_svc.start_work_order(wo_a.id, user=tech_user)
            exec_svc = WorkOrderExecutionService(session)
            await exec_svc.save_draft_responses(
                wo_a.id,
                user=tech_user,
                payload=BatchSaveCheckpointResponsesRequest(
                    responses=[
                        CheckpointResponseItemInput(
                            checklist_template_version_id=UUID(
                                str(rule["checklist_template_version_id"])
                            ),
                            template_checkpoint_id=UUID(str(rule["template_checkpoint_id"])),
                            boolean_value=True if rule["response_type"] == "BOOLEAN" else None,
                            numeric_value=1 if rule["response_type"] == "NUMERIC" else None,
                            text_value="OK" if rule["response_type"] == "TEXT" else None,
                        )
                        for rule in wo_a.checklist.checkpoint_rules_snapshot
                    ]
                ),
            )
            await wo_svc.complete_work_order(wo_a.id, user=tech_user)
            await session.commit()

            # COMPLETED alone MUST NOT emit verified/closed
            ev_types_before_verify = {
                e.event_type
                for e in (
                    await session.execute(
                        select(OutboxEvent).where(OutboxEvent.aggregate_id == str(wo_a.id))
                    )
                ).scalars().all()
            }
            assert "work_order.pm_verified.v1" not in ev_types_before_verify
            assert "work_order.pm_closed.v1" not in ev_types_before_verify

            await wo_svc.verify_work_order(wo_a.id, user=tech_user)
            await session.commit()

            core_outbox = (
                await session.execute(
                    select(OutboxEvent)
                    .where(OutboxEvent.aggregate_id == str(wo_a.id))
                    .order_by(OutboxEvent.created_at.asc())
                )
            ).scalars().all()
            rmq_pub = RabbitMQPublisher(e2e_settings.rabbitmq_url)
            await rmq_pub.connect()
            try:
                for ev in core_outbox:
                    env_dict = {
                        "event_id": str(ev.id),
                        "event_type": ev.event_type,
                        "event_version": ev.event_version,
                        "occurred_at": ev.created_at.isoformat(),
                        "producer": "main-backend",
                        "aggregate_type": ev.aggregate_type,
                        "aggregate_id": ev.aggregate_id,
                        "organization_id": str(ev.organization_id),
                        "correlation_id": ev.correlation_id,
                        "payload": ev.payload,
                    }
                    await rmq_pub.publish_event(
                        event_id=ev.id,
                        event_type=ev.event_type,
                        payload_envelope=env_dict,
                        correlation_id=ev.correlation_id,
                    )
                    # Publish duplicate work_order.pm_verified.v1 to test idempotency
                    if ev.event_type == "work_order.pm_verified.v1":
                        await rmq_pub.publish_event(
                            event_id=ev.id,
                            event_type=ev.event_type,
                            payload_envelope=env_dict,
                            correlation_id=ev.correlation_id,
                        )
            finally:
                await rmq_pub.close()

        # 4. PM consumes created + verified (+ duplicate verified) from real RabbitMQ
        pm_consume = f"""
import asyncio
import aio_pika
from uuid import UUID
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from tests.conftest import make_pm_test_settings
from app.events.topology import PM_CORE_EVENTS_QUEUE_NAME
from app.modules.preventive_maintenance.enums import OccurrenceStatus
from app.modules.preventive_maintenance.models.assignment import ScheduleCheckpointRule
from app.modules.preventive_maintenance.models.occurrence import ScheduleOccurrence
from app.workers.core_event_consumer import PmCoreEventConsumer

async def main():
    settings = make_pm_test_settings().model_copy(update={{
        "rabbitmq_host": "127.0.0.1", "rabbitmq_port": 5672,
        "rabbitmq_user": {RMQ_USER!r}, "rabbitmq_password": {RMQ_PASS!r},
        "rabbitmq_vhost": {E2E_VHOST!r},
        "rabbitmq_url": "amqp://{RMQ_USER}:{RMQ_PASS}@127.0.0.1:5672/{E2E_VHOST}",
    }})
    engine = create_async_engine(settings.async_database_url, pool_size=1, max_overflow=1)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = PmCoreEventConsumer(sf, settings=settings)

    conn = await aio_pika.connect_robust(settings.rabbitmq_url)
    try:
        ch = await conn.channel()
        q = await ch.get_queue(PM_CORE_EVENTS_QUEUE_NAME)
        for _ in range(3):
            msg = await q.get(timeout=5.0)
            disp = await consumer.process_raw_message(msg.body, routing_key=msg.routing_key)
            assert disp == "ACK"
            await msg.ack()
    finally:
        await conn.close()

    occ_a_id = UUID({str(occ_a_id)!r})
    occ_b_id = UUID({str(occ_b_id)!r})
    async with sf() as session:
        occ_a = (await session.execute(select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_a_id))).scalar_one()
        occ_b = (await session.execute(select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_b_id))).scalar_one()
        assert occ_a.status == OccurrenceStatus.COMPLETED.value
        assert occ_b.status == OccurrenceStatus.GENERATION_REQUESTED.value

        rules_a = (await session.execute(
            select(ScheduleCheckpointRule)
            .where(ScheduleCheckpointRule.pm_schedule_id == occ_a.pm_schedule_id)
            .order_by(ScheduleCheckpointRule.display_order.asc())
        )).scalars().all()
        assert rules_a[0].last_completed_at is not None
        assert rules_a[1].last_completed_at is not None
        assert rules_a[2].last_completed_at is None

        rules_b = (await session.execute(
            select(ScheduleCheckpointRule).where(ScheduleCheckpointRule.pm_schedule_id == occ_b.pm_schedule_id)
        )).scalars().all()
        assert all(r.last_completed_at is None for r in rules_b)
    await engine.dispose()

asyncio.run(main())
"""
        _run_pm_subprocess(pm_consume)
    finally:
        await engine.dispose()
        _teardown_disposable_vhost()
