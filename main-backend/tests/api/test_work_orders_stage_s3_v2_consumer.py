"""Stage S3 — Core Work Order Consumer V2, Dual V1/V2, & Cross-Version Idempotency Tests.

Runs exclusively against ``cmms_test``.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.events.inbox import CoreInboxEvent
from app.events.models import OutboxEvent
from app.events.schemas import (
    EventEnvelope,
    PmChecklistSourceSnapshotV2Payload,
    PmOccurrenceCheckpointSnapshotPayload,
    PmOccurrenceCheckpointSnapshotV2Payload,
    PmWorkOrderCreateRequestedV1Payload,
    PmWorkOrderCreateRequestedV2Payload,
)
from app.modules.checklists.enums import TemplateVersionState
from app.modules.work_orders.models import WorkOrder
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_pm_internal_and_permissions_phase2 import (
    _create_asset,
    _create_custom_role_user,
    _create_location,
    _create_org,
)
from tests.api.test_work_orders_stage_s2_multi_checklist import _seed_flat_published_checklist


def _v2_envelope_bytes(
    payload: PmWorkOrderCreateRequestedV2Payload,
    *,
    event_id: UUID | None = None,
    event_type: str = "pm.work_order.create.requested.v2",
) -> bytes:
    env = EventEnvelope(
        event_id=event_id or uuid4(),
        event_type=event_type,
        event_version=2,
        producer="pm-scheduler",
        aggregate_type="pm_occurrence",
        aggregate_id=str(payload.pm_occurrence_id),
        organization_id=payload.organization_id,
        correlation_id=f"corr-{uuid4().hex[:8]}",
        payload=payload,
    )
    return json.dumps(env.model_dump(mode="json")).encode("utf-8")


def _v1_envelope_bytes(
    payload: PmWorkOrderCreateRequestedV1Payload,
    *,
    event_id: UUID | None = None,
) -> bytes:
    env = EventEnvelope(
        event_id=event_id or uuid4(),
        event_type="pm.work_order.create.requested.v1",
        event_version=1,
        producer="pm-scheduler",
        aggregate_type="pm_occurrence",
        aggregate_id=str(payload.pm_occurrence_id),
        organization_id=payload.organization_id,
        correlation_id=f"corr-{uuid4().hex[:8]}",
        payload=payload,
    )
    return json.dumps(env.model_dump(mode="json")).encode("utf-8")


@pytest.mark.anyio
async def test_stage_s3_core_consumer_v2_multi_checklist_and_cross_version_idempotency(
    clean_db: None,
) -> None:
    org_id = await _create_org(f"S3 Core Org {uuid4().hex[:6]}")
    tech_id, _ = await _create_custom_role_user(
        f"s3tech-{uuid4().hex[:6]}@example.com",
        org_id,
        "S3_TECH",
        ["work_orders.read"],
    )
    loc_id = await _create_location("Plant S3", "AREA", tz="UTC")
    asset_id = await _create_asset(org_id, "CNC Lathe S3", location_id=loc_id)

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        async with sf() as session:
            tpl_a, ver_a, cps_a = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-S3A",
                name="Cleaning & Housekeeping",
                checkpoints=[("CP-001", "Clean bed", "BOOLEAN")],
            )
            tpl_b, ver_b, cps_b = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-S3B",
                name="Lubrication & Greasing",
                checkpoints=[
                    ("CP-002", "Oil level", "NUMERIC"),
                    ("CP-003", "Grease points", "BOOLEAN"),
                ],
            )
            await session.commit()

        now = datetime.now(timezone.utc)
        occ_id = uuid4()
        idem_key = f"pm:s3:{uuid4()}"
        src_a = PmChecklistSourceSnapshotV2Payload(
            checklist_template_id=tpl_a.id,
            checklist_template_version_id=ver_a.id,
            checklist_template_code="CHK-S3A",
            checklist_template_name="Cleaning & Housekeeping",
            checklist_version_number=1,
            display_order=1,
        )
        src_b = PmChecklistSourceSnapshotV2Payload(
            checklist_template_id=tpl_b.id,
            checklist_template_version_id=ver_b.id,
            checklist_template_code="CHK-S3B",
            checklist_template_name="Lubrication & Greasing",
            checklist_version_number=1,
            display_order=2,
        )
        v2_payload = PmWorkOrderCreateRequestedV2Payload(
            organization_id=org_id,
            pm_occurrence_id=occ_id,
            pm_occurrence_code="PMO-S3-001",
            pm_schedule_id=uuid4(),
            pm_schedule_code="PMS-S3-001",
            pm_assignment_batch_id=uuid4(),
            pm_assignment_batch_code="PMB-S3-001",
            idempotency_key=idem_key,
            asset_id=asset_id,
            asset_code_snapshot="AST-S3",
            asset_name_snapshot="CNC Lathe S3",
            location_id_snapshot=loc_id,
            assignee_type="USER",
            assignee_user_id=tech_id,
            assignee_name_snapshot="Tech S3",
            checklist_template_id=tpl_a.id,
            checklist_template_version_id=ver_a.id,
            checklist_template_code_snapshot="CHK-S3A",
            checklist_template_name_snapshot="Cleaning & Housekeeping",
            checklist_version_number_snapshot=1,
            is_multi_checklist=True,
            checklist_sources=[src_a, src_b],
            due_at=now + timedelta(days=1),
            scheduled_start_at=now + timedelta(days=1),
            timezone_snapshot="UTC",
            trigger_reason="SCHEDULED",
            checkpoint_rules=[
                PmOccurrenceCheckpointSnapshotV2Payload(
                    occurrence_checkpoint_rule_id=uuid4(),
                    schedule_checkpoint_rule_id=uuid4(),
                    checklist_template_id=tpl_a.id,
                    checklist_template_version_id=ver_a.id,
                    checklist_template_code="CHK-S3A",
                    checklist_template_name="Cleaning & Housekeeping",
                    checklist_version_number=1,
                    template_group_id=ver_a.id,
                    template_checkpoint_id=cps_a[0].id,
                    checkpoint_code="CP-001",
                    group_name="Cleaning & Housekeeping",
                    prompt="Clean bed",
                    response_type="BOOLEAN",
                    is_required=True,
                    display_order=1,
                    interval_value=1,
                    interval_unit="DAY",
                    photo_evidence_policy="REQUIRED",
                    rule_due_at=now + timedelta(days=1),
                ),
                PmOccurrenceCheckpointSnapshotV2Payload(
                    occurrence_checkpoint_rule_id=uuid4(),
                    schedule_checkpoint_rule_id=uuid4(),
                    checklist_template_id=tpl_b.id,
                    checklist_template_version_id=ver_b.id,
                    checklist_template_code="CHK-S3B",
                    checklist_template_name="Lubrication & Greasing",
                    checklist_version_number=1,
                    template_group_id=ver_b.id,
                    template_checkpoint_id=cps_b[0].id,
                    checkpoint_code="CP-002",
                    group_name="Lubrication & Greasing",
                    prompt="Oil level",
                    response_type="NUMERIC",
                    is_required=True,
                    display_order=2,
                    interval_value=7,
                    interval_unit="DAY",
                    rule_due_at=now + timedelta(days=1),
                ),
                PmOccurrenceCheckpointSnapshotV2Payload(
                    occurrence_checkpoint_rule_id=uuid4(),
                    schedule_checkpoint_rule_id=uuid4(),
                    checklist_template_id=tpl_b.id,
                    checklist_template_version_id=ver_b.id,
                    checklist_template_code="CHK-S3B",
                    checklist_template_name="Lubrication & Greasing",
                    checklist_version_number=1,
                    template_group_id=ver_b.id,
                    template_checkpoint_id=cps_b[1].id,
                    checkpoint_code="CP-003",
                    group_name="Lubrication & Greasing",
                    prompt="Grease points",
                    response_type="BOOLEAN",
                    is_required=False,
                    display_order=3,
                    interval_value=7,
                    interval_unit="DAY",
                    rule_due_at=now + timedelta(days=1),
                ),
            ],
        )

        consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)
        event_id_1 = uuid4()
        raw_v2 = _v2_envelope_bytes(v2_payload, event_id=event_id_1)

        # 1. Routing key mismatch -> DLQ
        assert (
            await consumer.process_raw_message(
                raw_v2, routing_key="pm.work_order.create.requested.v1"
            )
            == "DLQ"
        )

        # 2. Valid V2 delivery -> ACK, 1 WO created with 2 sources and 3 checkpoints
        assert (
            await consumer.process_raw_message(
                raw_v2, routing_key="pm.work_order.create.requested.v2"
            )
            == "ACK"
        )

        # 3. Same V2 event_id redelivered -> inbox deduplicates & ACKs
        assert (
            await consumer.process_raw_message(
                raw_v2, routing_key="pm.work_order.create.requested.v2"
            )
            == "ACK"
        )

        # 4. New event_id, same pm_occurrence_id (V2) -> 1 WO, no duplicate
        assert (
            await consumer.process_raw_message(
                _v2_envelope_bytes(v2_payload, event_id=uuid4()),
                routing_key="pm.work_order.create.requested.v2",
            )
            == "ACK"
        )

        # 5. Cross-version duplicate: V1 delivered for SAME pm_occurrence_id -> 1 WO
        v1_dup_payload = PmWorkOrderCreateRequestedV1Payload(
            organization_id=org_id,
            pm_occurrence_id=occ_id,
            pm_occurrence_code="PMO-S3-001",
            pm_schedule_id=v2_payload.pm_schedule_id,
            pm_assignment_batch_id=v2_payload.pm_assignment_batch_id,
            idempotency_key=idem_key,
            asset_id=asset_id,
            assignee_type="USER",
            assignee_user_id=tech_id,
            checklist_template_id=tpl_a.id,
            checklist_template_version_id=ver_a.id,
            checklist_template_code_snapshot="CHK-S3A",
            checklist_template_name_snapshot="Cleaning & Housekeeping",
            checklist_version_number_snapshot=1,
            due_at=now + timedelta(days=1),
            timezone_snapshot="UTC",
            trigger_reason="SCHEDULED",
            checkpoint_rules=[
                PmOccurrenceCheckpointSnapshotPayload(
                    occurrence_checkpoint_rule_id=uuid4(),
                    schedule_checkpoint_rule_id=uuid4(),
                    template_group_id=ver_a.id,
                    template_checkpoint_id=cps_a[0].id,
                    checkpoint_code="CP-001",
                    group_name="Cleaning & Housekeeping",
                    prompt="Clean bed",
                    response_type="BOOLEAN",
                    is_required=True,
                    display_order=1,
                    interval_value=1,
                    interval_unit="DAY",
                    rule_due_at=now + timedelta(days=1),
                )
            ],
        )
        assert (
            await consumer.process_raw_message(
                _v1_envelope_bytes(v1_dup_payload),
                routing_key="pm.work_order.create.requested.v1",
            )
            == "ACK"
        )

        async with sf() as session:
            wos = (
                await session.execute(
                    select(WorkOrder)
                    .options(selectinload(WorkOrder.checklist))
                    .where(WorkOrder.organization_id == org_id)
                )
            ).scalars().all()
            assert len(wos) == 1
            wo = wos[0]
            assert wo.title == "PM: CNC Lathe S3 — Cleaning & Housekeeping (+1 more)"
            assert wo.checklist is not None
            assert wo.checklist.is_multi_checklist is True
            assert len(wo.checklist.checklist_sources_snapshot) == 2
            assert len(wo.checklist.checkpoint_rules_snapshot) == 3

            created_outbox = (
                await session.execute(
                    select(OutboxEvent).where(
                        OutboxEvent.organization_id == org_id,
                        OutboxEvent.event_type == "work_order.pm_created.v1",
                    )
                )
            ).scalars().all()
            assert len(created_outbox) >= 1

        # 6. Reverse cross-version duplicate: V1 first then V2 for a new occurrence
        occ_v1_first = uuid4()
        v1_first_payload = v1_dup_payload.model_copy(
            update={
                "pm_occurrence_id": occ_v1_first,
                "pm_occurrence_code": "PMO-S3-002",
                "idempotency_key": f"pm:s3:{uuid4()}",
            }
        )
        assert (
            await consumer.process_raw_message(
                _v1_envelope_bytes(v1_first_payload),
                routing_key="pm.work_order.create.requested.v1",
            )
            == "ACK"
        )
        v2_second_payload = v2_payload.model_copy(
            update={
                "pm_occurrence_id": occ_v1_first,
                "pm_occurrence_code": "PMO-S3-002",
                "idempotency_key": v1_first_payload.idempotency_key,
            }
        )
        assert (
            await consumer.process_raw_message(
                _v2_envelope_bytes(v2_second_payload),
                routing_key="pm.work_order.create.requested.v2",
            )
            == "ACK"
        )
        async with sf() as session:
            wos_after = (
                await session.execute(
                    select(WorkOrder).where(WorkOrder.organization_id == org_id)
                )
            ).scalars().all()
            assert len(wos_after) == 2

        # 7. Permanent rejection via V2 consumer:
        #    checkpoint from Source A claiming Source B's version
        bad_occ_id = uuid4()
        bad_payload = v2_payload.model_copy(
            update={
                "pm_occurrence_id": bad_occ_id,
                "pm_occurrence_code": "PMO-S3-BAD",
                "idempotency_key": f"pm:s3:{uuid4()}",
                "is_multi_checklist": False,
                "checklist_sources": [src_b],
                "checklist_template_id": tpl_b.id,
                "checklist_template_version_id": ver_b.id,
                "checklist_template_code_snapshot": "CHK-S3B",
                "checklist_template_name_snapshot": "Lubrication & Greasing",
                "checkpoint_rules": [
                    PmOccurrenceCheckpointSnapshotV2Payload(
                        occurrence_checkpoint_rule_id=uuid4(),
                        schedule_checkpoint_rule_id=uuid4(),
                        checklist_template_id=tpl_b.id,
                        checklist_template_version_id=ver_b.id,
                        checklist_template_code="CHK-S3B",
                        checklist_template_name="Lubrication & Greasing",
                        checklist_version_number=1,
                        template_group_id=ver_b.id,
                        template_checkpoint_id=cps_a[0].id,  # belongs to A, not B!
                        checkpoint_code="CP-001",
                        group_name="Lubrication & Greasing",
                        prompt="Mismatch",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=1,
                        interval_value=1,
                        interval_unit="DAY",
                        rule_due_at=now + timedelta(days=1),
                    )
                ],
            }
        )
        bad_event_id = uuid4()
        assert (
            await consumer.process_raw_message(
                _v2_envelope_bytes(bad_payload, event_id=bad_event_id),
                routing_key="pm.work_order.create.requested.v2",
            )
            == "ACK"
        )
        async with sf() as session:
            inbox_rej = (
                await session.execute(
                    select(CoreInboxEvent).where(CoreInboxEvent.event_id == bad_event_id)
                )
            ).scalar_one()
            assert inbox_rej.status == "REJECTED"
            rej_outbox = (
                await session.execute(
                    select(OutboxEvent).where(
                        OutboxEvent.aggregate_id == str(bad_occ_id),
                        OutboxEvent.event_type == "work_order.pm_generation_rejected.v1",
                    )
                )
            ).scalar_one()
            assert rej_outbox.payload["error_code"] == "CHECKPOINT_NOT_IN_TEMPLATE_VERSION"

        # 8. Draft version rejection via V2 consumer
        async with sf() as session:
            tpl_d, ver_d, cps_d = await _seed_flat_published_checklist(
                session,
                org_id=org_id,
                actor_id=tech_id,
                code="CHK-DFT",
                name="Draft Checklist",
                state=TemplateVersionState.DRAFT.value,
                checkpoints=[("CP-DFT", "Draft CP", "BOOLEAN")],
            )
            await session.commit()

        src_d = PmChecklistSourceSnapshotV2Payload(
            checklist_template_id=tpl_d.id,
            checklist_template_version_id=ver_d.id,
            checklist_template_code="CHK-DFT",
            checklist_template_name="Draft Checklist",
            checklist_version_number=1,
            display_order=1,
        )
        draft_occ_id = uuid4()
        draft_payload = v2_payload.model_copy(
            update={
                "pm_occurrence_id": draft_occ_id,
                "pm_occurrence_code": "PMO-S3-DFT",
                "idempotency_key": f"pm:s3:{uuid4()}",
                "is_multi_checklist": False,
                "checklist_sources": [src_d],
                "checklist_template_id": tpl_d.id,
                "checklist_template_version_id": ver_d.id,
                "checklist_template_code_snapshot": "CHK-DFT",
                "checklist_template_name_snapshot": "Draft Checklist",
                "checkpoint_rules": [
                    PmOccurrenceCheckpointSnapshotV2Payload(
                        occurrence_checkpoint_rule_id=uuid4(),
                        schedule_checkpoint_rule_id=uuid4(),
                        checklist_template_id=tpl_d.id,
                        checklist_template_version_id=ver_d.id,
                        checklist_template_code="CHK-DFT",
                        checklist_template_name="Draft Checklist",
                        checklist_version_number=1,
                        template_group_id=ver_d.id,
                        template_checkpoint_id=cps_d[0].id,
                        checkpoint_code="CP-DFT",
                        group_name="Draft Checklist",
                        prompt="Draft CP",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=1,
                        interval_value=1,
                        interval_unit="DAY",
                        rule_due_at=now + timedelta(days=1),
                    )
                ],
            }
        )
        assert (
            await consumer.process_raw_message(
                _v2_envelope_bytes(draft_payload),
                routing_key="pm.work_order.create.requested.v2",
            )
            == "ACK"
        )
        async with sf() as session:
            rej_draft = (
                await session.execute(
                    select(OutboxEvent).where(
                        OutboxEvent.aggregate_id == str(draft_occ_id),
                        OutboxEvent.event_type == "work_order.pm_generation_rejected.v1",
                    )
                )
            ).scalar_one()
            assert rej_draft.payload["error_code"] == "CHECKLIST_VERSION_NOT_PUBLISHED"
    finally:
        await engine.dispose()
