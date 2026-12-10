# ruff: noqa: E501
"""Stage S3 — Live RabbitMQ E2E Multi-Checklist PM -> Core -> PM Integration Test.

Uses a disposable RabbitMQ vhost (``cmms_s3_e2e_test``) on localhost:5672 and
isolated PostgreSQL database ``cmms_test``. Never touches ``generic_cmms``,
``generic_cmms_v1``, or the default ``/`` vhost used by running containers.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import datetime, timezone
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
from app.events.schemas import (
    EventEnvelope,
    PmOccurrenceCheckpointSnapshotPayload,
    PmWorkOrderCreateRequestedV1Payload,
)
from app.events.topology import CORE_WORK_ORDER_COMMANDS_QUEUE_NAME, setup_rabbitmq_topology
from app.modules.identity.models import User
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

E2E_VHOST = "cmms_s3_e2e_test"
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
async def test_stage_s3_live_rabbitmq_multi_checklist_e2e_cycle(clean_db: None) -> None:
    """Full live RabbitMQ E2E: PM V2 publish -> Core V2 consume -> WO close -> PM recurrence."""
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
        # 1. Seed Core entities (org, tech, 2 assets, 3 published Checklists)
        org_id = await _create_org(f"E2E S3 Org {uuid4().hex[:6]}")
        tech_id, _ = await _create_custom_role_user(
            f"e2etech-{uuid4().hex[:6]}@example.com",
            org_id,
            "E2E_TECH",
            ["work_orders.read", "work_orders.start", "work_orders.complete", "work_orders.close"],
        )
        loc_id = await _create_location("E2E Plant", "AREA", tz="UTC")
        asset_a = await _create_asset(org_id, "E2E CNC Alpha", location_id=loc_id)
        asset_b = await _create_asset(org_id, "E2E CNC Beta", location_id=loc_id)

        async with sf() as session:
            tpl_1, ver_1, cps_1 = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-E1",
                name="Cleaning & Housekeeping",
                checkpoints=[("CP-E1", "Clean spindle", "BOOLEAN")],
            )
            tpl_2, ver_2, cps_2 = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-E2",
                name="Lubrication & Greasing",
                checkpoints=[("CP-E2", "Check oil pressure", "NUMERIC")],
            )
            tpl_3, ver_3, cps_3 = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-E3",
                name="Electrical & Controls",
                checkpoints=[("CP-E3", "Inspect E-Stop", "BOOLEAN")],
            )
            await session.commit()

        # 2. PM subprocess: seed 3-Checklist batch + 2 schedules, evaluate, dispatch V2, publish to RabbitMQ
        pm_produce_script = f"""
import asyncio
from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4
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
    settings = make_pm_test_settings().model_copy(
        update={{
            "rabbitmq_host": "127.0.0.1",
            "rabbitmq_port": 5672,
            "rabbitmq_user": {RMQ_USER!r},
            "rabbitmq_password": {RMQ_PASS!r},
            "rabbitmq_vhost": {E2E_VHOST!r},
            "rabbitmq_url": f"amqp://{{ {RMQ_USER!r} }}:{{ {RMQ_PASS!r} }}@127.0.0.1:5672/{{ {E2E_VHOST!r} }}",
        }}
    )
    engine = create_async_engine(settings.async_database_url, pool_size=1, max_overflow=1)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = UUID({str(org_id)!r})
    tech_id = UUID({str(tech_id)!r})
    asset_a = UUID({str(asset_a)!r})
    asset_b = UUID({str(asset_b)!r})
    sources = [
        (UUID({str(tpl_1.id)!r}), UUID({str(ver_1.id)!r}), "CHK-E1", "Cleaning & Housekeeping", UUID({str(cps_1[0].id)!r}), "CP-E1", "Clean spindle", "BOOLEAN"),
        (UUID({str(tpl_2.id)!r}), UUID({str(ver_2.id)!r}), "CHK-E2", "Lubrication & Greasing", UUID({str(cps_2[0].id)!r}), "CP-E2", "Check oil pressure", "NUMERIC"),
        (UUID({str(tpl_3.id)!r}), UUID({str(ver_3.id)!r}), "CHK-E3", "Electrical & Controls", UUID({str(cps_3[0].id)!r}), "CP-E3", "Inspect E-Stop", "BOOLEAN"),
    ]
    now_utc = datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc)
    future_utc = now_utc + timedelta(days=10)

    async with sf() as session:
        pm_tables = ", ".join(f"{{t.schema}}.{{t.name}}" for t in reversed(PmBase.metadata.sorted_tables))
        await session.execute(text(f"TRUNCATE TABLE {{pm_tables}} RESTART IDENTITY CASCADE"))
        batch = AssignmentBatch(
            organization_id=org_id,
            batch_code="PMB-E2E-01",
            name="E2E Multi-Checklist Batch",
            checklist_template_id=sources[0][0],
            checklist_template_version_id=sources[0][1],
            checklist_template_code_snapshot=sources[0][2],
            checklist_template_name_snapshot=sources[0][3],
            checklist_version_number_snapshot=1,
            assignee_type=AssigneeType.TECHNICIAN.value,
            assignee_user_id=tech_id,
            assignee_name_snapshot="E2E Tech",
            effective_start_date=date(2026, 12, 1),
            status=BatchStatus.ACTIVE.value,
            created_by_user_id=tech_id,
            updated_by_user_id=tech_id,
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

        for a_id, a_code, a_name, is_due in [(asset_a, "AST-A", "E2E CNC Alpha", True), (asset_b, "AST-B", "E2E CNC Beta", False)]:
            sched = PmSchedule(
                organization_id=org_id, schedule_code=f"PMS-{{a_code}}", assignment_batch_id=batch.id,
                asset_id=a_id, asset_code_snapshot=a_code, asset_name_snapshot=a_name,
                checklist_template_id=sources[0][0], checklist_template_version_id=sources[0][1],
                checklist_template_code_snapshot=sources[0][2], checklist_template_name_snapshot=sources[0][3],
                checklist_version_number_snapshot=1, assignee_type=AssigneeType.TECHNICIAN.value,
                assignee_user_id=tech_id, assignee_name_snapshot="E2E Tech",
                effective_start_date=date(2026, 12, 1), timezone="UTC",
                first_due_mode=FirstDueMode.IMMEDIATE.value,
                next_evaluation_due_at=(now_utc - timedelta(hours=1)) if is_due else future_utc,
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
                due_dt = (now_utc - timedelta(hours=1)) if (is_due and order in (1, 2)) else future_utc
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
        await eval_svc.evaluate_due_batch(evaluation_at=now_utc, batch_size=20)
        reconciler = PmReconciliationService(session)
        await reconciler.dispatch_due_occurrences(batch_size=20)

    publisher = PmRabbitMQPublisher(settings)
    await publisher.connect()
    try:
        async with publisher._connection.channel() as ch:
            await setup_pm_rabbitmq_topology(ch)
        worker = PmOutboxPublisherWorker(sf, publisher, settings)
        pub_cnt = await worker.process_cycle()
        assert pub_cnt == 1, f"Expected 1 published V2 command, got {{pub_cnt}}"
    finally:
        await publisher.close()

    async with sf() as session:
        occ = (await session.execute(select(ScheduleOccurrence))).scalar_one()
        print(str(occ.id))
    await engine.dispose()

asyncio.run(main())
"""
        occ_id = UUID(_run_pm_subprocess(pm_produce_script).splitlines()[-1].strip())

        # 3. Declare Core RabbitMQ topology & also publish a legacy V1 message onto real RabbitMQ
        conn = await aio_pika.connect_robust(e2e_settings.rabbitmq_url)
        try:
            channel = await conn.channel()
            await setup_rabbitmq_topology(channel)

            v1_occ_id = uuid4()
            v1_payload = PmWorkOrderCreateRequestedV1Payload(
                organization_id=org_id,
                pm_occurrence_id=v1_occ_id,
                pm_occurrence_code="PMO-V1-E2E",
                pm_schedule_id=uuid4(),
                pm_assignment_batch_id=uuid4(),
                idempotency_key=f"pm:v1-e2e:{uuid4()}",
                asset_id=asset_b,
                assignee_type="USER",
                assignee_user_id=tech_id,
                checklist_template_id=tpl_3.id,
                checklist_template_version_id=ver_3.id,
                checklist_template_code_snapshot="CHK-E3",
                checklist_template_name_snapshot="Electrical & Controls",
                checklist_version_number_snapshot=1,
                due_at=datetime.now(timezone.utc),
                timezone_snapshot="UTC",
                trigger_reason="SCHEDULED",
                checkpoint_rules=[
                    PmOccurrenceCheckpointSnapshotPayload(
                        occurrence_checkpoint_rule_id=uuid4(),
                        schedule_checkpoint_rule_id=uuid4(),
                        template_group_id=ver_3.id,
                        template_checkpoint_id=cps_3[0].id,
                        checkpoint_code="CP-E3",
                        group_name="Electrical & Controls",
                        prompt="Inspect E-Stop",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=1,
                        interval_value=7,
                        interval_unit="DAY",
                        rule_due_at=datetime.now(timezone.utc),
                    )
                ],
            )
            v1_env = EventEnvelope(
                event_type="pm.work_order.create.requested.v1",
                event_version=1,
                producer="pm-scheduler",
                aggregate_type="pm_occurrence",
                aggregate_id=str(v1_occ_id),
                organization_id=org_id,
                payload=v1_payload,
            )
            exchange = await channel.get_exchange("cmms.events")
            await exchange.publish(
                aio_pika.Message(
                    body=json.dumps(v1_env.model_dump(mode="json")).encode("utf-8"),
                    content_type="application/json",
                ),
                routing_key="pm.work_order.create.requested.v1",
            )

            # 4. Consume BOTH V2 (from PM outbox) and V1 from real RabbitMQ queue core.work_order_commands
            queue = await channel.get_queue(CORE_WORK_ORDER_COMMANDS_QUEUE_NAME)
            consumer = CoreWorkOrderCommandConsumer(sf, settings=e2e_settings)
            consumed_rks: list[str] = []
            for _ in range(2):
                msg = await queue.get(timeout=5.0)
                disp = await consumer.process_raw_message(
                    msg.body,
                    routing_key=msg.routing_key,
                )
                assert disp == "ACK"
                consumed_rks.append(msg.routing_key or "")
                await msg.ack()
            assert "pm.work_order.create.requested.v2" in consumed_rks
            assert "pm.work_order.create.requested.v1" in consumed_rks
        finally:
            await conn.close()

        # 5. Verify Core Work Order snapshot & close Asset A's WO; publish Core outbox events to RabbitMQ
        async with sf() as session:
            wos = (
                await session.execute(
                    select(WorkOrder)
                    .options(selectinload(WorkOrder.checklist), selectinload(WorkOrder.origin))
                    .where(WorkOrder.organization_id == org_id)
                )
            ).scalars().all()
            assert len(wos) == 2
            wo_a = next(w for w in wos if w.asset_id == asset_a)
            assert wo_a.checklist is not None
            assert wo_a.checklist.is_multi_checklist is True
            assert len(wo_a.checklist.checklist_sources_snapshot) == 2
            assert [s["checklist_template_code"] for s in wo_a.checklist.checklist_sources_snapshot] == [
                "CHK-E1",
                "CHK-E2",
            ]
            assert len(wo_a.checklist.checkpoint_rules_snapshot) == 2

            tech_user = (
                await session.execute(select(User).where(User.id == tech_id))
            ).scalar_one()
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
            await wo_svc.close_work_order(wo_a.id, user=tech_user)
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
                    await rmq_pub.publish_event(
                        event_id=ev.id,
                        event_type=ev.event_type,
                        payload_envelope={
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
                        },
                        correlation_id=ev.correlation_id,
                    )
            finally:
                await rmq_pub.close()

        # 6. PM subprocess: consume work_order.pm_created.v1 & work_order.pm_closed.v1 from real RabbitMQ
        pm_consume_script = f"""
import asyncio
import aio_pika
from uuid import UUID
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from app.database.base import PmBase
from tests.conftest import make_pm_test_settings
from app.events.topology import PM_CORE_EVENTS_QUEUE_NAME
from app.modules.preventive_maintenance.enums import OccurrenceStatus
from app.modules.preventive_maintenance.models.assignment import ScheduleCheckpointRule
from app.modules.preventive_maintenance.models.occurrence import ScheduleOccurrence
from app.workers.core_event_consumer import PmCoreEventConsumer

async def main():
    settings = make_pm_test_settings().model_copy(
        update={{
            "rabbitmq_host": "127.0.0.1",
            "rabbitmq_port": 5672,
            "rabbitmq_user": {RMQ_USER!r},
            "rabbitmq_password": {RMQ_PASS!r},
            "rabbitmq_vhost": {E2E_VHOST!r},
            "rabbitmq_url": f"amqp://{{ {RMQ_USER!r} }}:{{ {RMQ_PASS!r} }}@127.0.0.1:5672/{{ {E2E_VHOST!r} }}",
        }}
    )
    engine = create_async_engine(settings.async_database_url, pool_size=1, max_overflow=1)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    consumer = PmCoreEventConsumer(sf, settings=settings)

    conn = await aio_pika.connect_robust(settings.rabbitmq_url)
    try:
        ch = await conn.channel()
        q = await ch.get_queue(PM_CORE_EVENTS_QUEUE_NAME)
        for _ in range(2):
            msg = await q.get(timeout=5.0)
            disp = await consumer.process_raw_message(msg.body, routing_key=msg.routing_key)
            assert disp == "ACK", f"Expected ACK, got {{disp}}"
            await msg.ack()
    finally:
        await conn.close()

    occ_id = UUID({str(occ_id)!r})
    wo_id = UUID({str(wo_a.id)!r})
    async with sf() as session:
        occ = (await session.execute(select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_id))).scalar_one()
        assert occ.status == OccurrenceStatus.COMPLETED.value, f"Got {{occ.status}}"
        assert occ.work_order_id == wo_id
        rules = (
            await session.execute(
                select(ScheduleCheckpointRule).order_by(ScheduleCheckpointRule.display_order.asc())
            )
        ).scalars().all()
        asset_a_rules = [r for r in rules if r.pm_schedule_id == occ.pm_schedule_id]
        asset_b_rules = [r for r in rules if r.pm_schedule_id != occ.pm_schedule_id]
        # Only CP-E1 and CP-E2 (included in occ) should have advanced!
        assert asset_a_rules[0].last_completed_at is not None
        assert asset_a_rules[1].last_completed_at is not None
        assert asset_a_rules[2].last_completed_at is None
        # Asset B rules must remain untouched
        assert all(r.last_completed_at is None for r in asset_b_rules)
    await engine.dispose()

asyncio.run(main())
"""
        _run_pm_subprocess(pm_consume_script)
    finally:
        await engine.dispose()
        _teardown_disposable_vhost()
