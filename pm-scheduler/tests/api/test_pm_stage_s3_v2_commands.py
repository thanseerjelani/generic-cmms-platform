"""Stage S3 — PM Scheduler V2 Event Contract, Producer, Retry/Reissue & Outbox Tests.

Runs against isolated ``cmms_test`` PostgreSQL database.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    BatchAssetActivationStatus,
    BatchAssetValidationStatus,
    BatchStatus,
    FirstDueMode,
    FrequencyType,
    IntervalUnit,
    OccurrenceStatus,
    OutboxStatus,
    ScheduleStatus,
)
from app.modules.preventive_maintenance.models.assignment import (
    AssignmentBatch,
    AssignmentBatchAsset,
    AssignmentBatchChecklistSource,
    PmSchedule,
    ScheduleCheckpointRule,
)
from app.modules.preventive_maintenance.models.occurrence import (
    OccurrenceCheckpointRule,
    PmOutboxEvent,
    ScheduleOccurrence,
)
from app.modules.preventive_maintenance.schemas.events import (
    PmChecklistSourceSnapshotV2Payload,
    PmOccurrenceCheckpointSnapshotV2Payload,
    PmWorkOrderCreateRequestedV2Payload,
)
from app.modules.preventive_maintenance.services.evaluation_service import PmEvaluationService
from app.modules.preventive_maintenance.services.reconciliation_service import (
    PmReconciliationService,
    _build_wo_create_command_payload,
)
from app.workers.outbox_publisher import PmOutboxPublisherWorker
from tests.api.test_pm_phase2_integration import _make_pm_app_with_stub
from tests.api.test_pm_phase4_messaging_and_reconciliation import Phase4CoreStub
from tests.conftest import make_pm_test_settings


async def _seed_multi_checklist_batch_and_run_eval(
    sf: async_sessionmaker[AsyncSession],
    _stub: Phase4CoreStub,
) -> dict[str, UUID]:
    org_id = uuid4()
    planner_id = uuid4()
    tech_id = uuid4()
    asset_a = uuid4()
    asset_b = uuid4()
    tpl_a, ver_a = uuid4(), uuid4()
    tpl_b, ver_b = uuid4(), uuid4()
    tpl_c, ver_c = uuid4(), uuid4()
    now_utc = datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc)
    future_utc = now_utc + timedelta(days=10)

    async with sf() as session:
        batch = AssignmentBatch(
            organization_id=org_id,
            batch_code=f"PMB-{uuid4().hex[:6]}",
            name="Stage S3 Multi-Checklist Batch",
            checklist_template_id=tpl_a,
            checklist_template_version_id=ver_a,
            checklist_template_code_snapshot="CHK-A",
            checklist_template_name_snapshot="Cleaning",
            checklist_version_number_snapshot=1,
            assignee_type=AssigneeType.TECHNICIAN.value,
            assignee_user_id=tech_id,
            assignee_name_snapshot="Tech S3",
            effective_start_date=date(2026, 12, 1),
            status=BatchStatus.ACTIVE.value,
            created_by_user_id=planner_id,
            updated_by_user_id=planner_id,
        )
        session.add(batch)
        await session.flush()

        for order, (tid, vid, code, name) in enumerate(
            [
                (tpl_a, ver_a, "CHK-A", "Cleaning"),
                (tpl_b, ver_b, "CHK-B", "Lubrication"),
                (tpl_c, ver_c, "CHK-C", "Electrical"),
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
                    checklist_version_number_snapshot=1,
                    display_order=order,
                )
            )

        for a_id, a_code, a_name, due_b in [
            (asset_a, "AST-A", "Machine A", now_utc - timedelta(hours=1)),
            (asset_b, "AST-B", "Machine B", future_utc),
        ]:
            sched = PmSchedule(
                organization_id=org_id,
                schedule_code=f"PMS-{uuid4().hex[:6]}",
                assignment_batch_id=batch.id,
                asset_id=a_id,
                asset_code_snapshot=a_code,
                asset_name_snapshot=a_name,
                checklist_template_id=tpl_a,
                checklist_template_version_id=ver_a,
                checklist_template_code_snapshot="CHK-A",
                checklist_template_name_snapshot="Cleaning",
                checklist_version_number_snapshot=1,
                assignee_type=AssigneeType.TECHNICIAN.value,
                assignee_user_id=tech_id,
                assignee_name_snapshot="Tech S3",
                effective_start_date=date(2026, 12, 1),
                timezone="UTC",
                first_due_mode=FirstDueMode.IMMEDIATE.value,
                next_evaluation_due_at=now_utc - timedelta(hours=1),
                status=ScheduleStatus.ACTIVE.value,
                created_by_user_id=planner_id,
                updated_by_user_id=planner_id,
            )
            session.add(sched)
            await session.flush()
            session.add(
                AssignmentBatchAsset(
                    assignment_batch_id=batch.id,
                    organization_id=org_id,
                    asset_id=a_id,
                    asset_code_snapshot=a_code,
                    asset_name_snapshot=a_name,
                    validation_status=BatchAssetValidationStatus.VALID.value,
                    activation_status=BatchAssetActivationStatus.ACTIVE.value,
                    pm_schedule_id=sched.id,
                )
            )
            # Rule 1 (CHK-A): always due
            # Rule 2 (CHK-B): due on asset_a, future on asset_b
            # Rule 3 (CHK-C): future on both assets (so subset excludes CHK-C!)
            for order, (tid, vid, code, name, cp_code, due_dt) in enumerate(
                [
                    (tpl_a, ver_a, "CHK-A", "Cleaning", "CP-A1", now_utc - timedelta(hours=1)),
                    (tpl_b, ver_b, "CHK-B", "Lubrication", "CP-B1", due_b),
                    (tpl_c, ver_c, "CHK-C", "Electrical", "CP-C1", future_utc),
                ],
                start=1,
            ):
                session.add(
                    ScheduleCheckpointRule(
                        organization_id=org_id,
                        pm_schedule_id=sched.id,
                        checklist_template_id=tid,
                        checklist_template_version_id=vid,
                        checklist_template_code_snapshot=code,
                        checklist_template_name_snapshot=name,
                        checklist_version_number_snapshot=1,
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
                        next_due_at=due_dt,
                        created_by_user_id=planner_id,
                        updated_by_user_id=planner_id,
                    )
                )
        await session.commit()

    async with sf() as session:
        eval_svc = PmEvaluationService(session, clock=lambda: now_utc)
        await eval_svc.evaluate_due_batch(evaluation_at=now_utc, batch_size=20)
        occs = (await session.execute(select(ScheduleOccurrence))).scalars().all()
        by_asset = {o.asset_id: o.id for o in occs}
        return {"occ_a_id": by_asset[asset_a], "occ_b_id": by_asset[asset_b]}


class _RecordingPublisher:
    def __init__(self) -> None:
        self.published: list[tuple[dict[str, object], str]] = []

    async def publish_event(
        self,
        *,
        event_id: UUID,
        event_type: str,
        payload_envelope: dict[str, object],
        correlation_id: str | None = None,
    ) -> None:
        self.published.append((payload_envelope, event_type))


def _make_v2_source(
    *,
    tpl_id: UUID,
    ver_id: UUID,
    code: str,
    name: str,
    ver_num: int = 1,
    order: int = 1,
) -> PmChecklistSourceSnapshotV2Payload:
    return PmChecklistSourceSnapshotV2Payload(
        checklist_template_id=tpl_id,
        checklist_template_version_id=ver_id,
        checklist_template_code=code,
        checklist_template_name=name,
        checklist_version_number=ver_num,
        display_order=order,
    )


def _make_v2_cp(
    *,
    src: PmChecklistSourceSnapshotV2Payload,
    cp_id: UUID,
    cp_code: str,
    order: int = 1,
    now: datetime | None = None,
) -> PmOccurrenceCheckpointSnapshotV2Payload:
    ts = now or datetime.now(timezone.utc)
    return PmOccurrenceCheckpointSnapshotV2Payload(
        occurrence_checkpoint_rule_id=uuid4(),
        schedule_checkpoint_rule_id=uuid4(),
        checklist_template_id=src.checklist_template_id,
        checklist_template_version_id=src.checklist_template_version_id,
        checklist_template_code=src.checklist_template_code,
        checklist_template_name=src.checklist_template_name,
        checklist_version_number=src.checklist_version_number,
        template_group_id=src.checklist_template_version_id,
        template_checkpoint_id=cp_id,
        checkpoint_code=cp_code,
        group_name=src.checklist_template_name,
        prompt=f"Check {cp_code}",
        response_type="BOOLEAN",
        is_required=True,
        display_order=order,
        interval_value=1,
        interval_unit="DAY",
        rule_due_at=ts,
    )


def test_stage_s3_v2_payload_schema_validation_and_rejections() -> None:
    now = datetime.now(timezone.utc)
    src_a = _make_v2_source(tpl_id=uuid4(), ver_id=uuid4(), code="CHK-A", name="Cleaning", order=1)
    src_b = _make_v2_source(tpl_id=uuid4(), ver_id=uuid4(), code="CHK-B", name="Lube", order=2)
    cp_a = _make_v2_cp(src=src_a, cp_id=uuid4(), cp_code="CP-A1", order=1, now=now)
    cp_b = _make_v2_cp(src=src_b, cp_id=uuid4(), cp_code="CP-B1", order=2, now=now)

    base_kwargs = {
        "organization_id": uuid4(),
        "pm_occurrence_id": uuid4(),
        "pm_occurrence_code": "PMO-0001",
        "pm_schedule_id": uuid4(),
        "pm_assignment_batch_id": uuid4(),
        "idempotency_key": f"pm:test:{uuid4()}",
        "asset_id": uuid4(),
        "assignee_type": "USER",
        "assignee_user_id": uuid4(),
        "checklist_template_id": src_a.checklist_template_id,
        "checklist_template_version_id": src_a.checklist_template_version_id,
        "checklist_template_code_snapshot": src_a.checklist_template_code,
        "checklist_template_name_snapshot": src_a.checklist_template_name,
        "checklist_version_number_snapshot": src_a.checklist_version_number,
        "is_multi_checklist": True,
        "checklist_sources": [src_a, src_b],
        "due_at": now,
        "timezone_snapshot": "UTC",
        "trigger_reason": "SCHEDULED",
        "checkpoint_rules": [cp_a, cp_b],
    }
    valid = PmWorkOrderCreateRequestedV2Payload(**base_kwargs)
    assert valid.is_multi_checklist is True
    assert len(valid.checklist_sources) == 2

    # 1. Duplicate source version rejected
    with pytest.raises(ValidationError):
        PmWorkOrderCreateRequestedV2Payload(**{**base_kwargs, "checklist_sources": [src_a, src_a]})

    # 2. Unused source in checklist_sources rejected
    with pytest.raises(ValidationError):
        PmWorkOrderCreateRequestedV2Payload(**{**base_kwargs, "checkpoint_rules": [cp_a]})

    # 3. Duplicate checkpoint identity rejected
    with pytest.raises(ValidationError):
        PmWorkOrderCreateRequestedV2Payload(
            **{**base_kwargs, "checkpoint_rules": [cp_a, cp_a, cp_b]}
        )

    # 4. Undeclared source provenance on checkpoint rejected
    src_c = _make_v2_source(tpl_id=uuid4(), ver_id=uuid4(), code="CHK-C", name="Filter", order=3)
    cp_c = _make_v2_cp(src=src_c, cp_id=uuid4(), cp_code="CP-C1", order=3, now=now)
    with pytest.raises(ValidationError):
        PmWorkOrderCreateRequestedV2Payload(
            **{**base_kwargs, "checkpoint_rules": [cp_a, cp_b, cp_c]}
        )

    # 5. is_multi_checklist mismatch rejected
    with pytest.raises(ValidationError):
        PmWorkOrderCreateRequestedV2Payload(**{**base_kwargs, "is_multi_checklist": False})

    # 6. Primary scalar header mismatch rejected
    with pytest.raises(ValidationError):
        PmWorkOrderCreateRequestedV2Payload(
            **{
                **base_kwargs,
                "checklist_template_id": src_b.checklist_template_id,
                "checklist_template_version_id": src_b.checklist_template_version_id,
            }
        )


@pytest.mark.anyio
async def test_stage_s3_v2_command_subset_sources_retry_reissue_and_v1_outbox_preserved(
    clean_pm_db: None,
) -> None:
    """Verify V2 command construction from S1 snapshots, subsetting, retry, reissue & V1 outbox."""
    stub = Phase4CoreStub()
    _app = _make_pm_app_with_stub(stub)
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    try:
        # Seed a 3-Checklist multi-asset batch & evaluate due occurrences via Stage S1 helper
        seeded = await _seed_multi_checklist_batch_and_run_eval(sf, stub)
        occ_a_id: UUID = seeded["occ_a_id"]
        occ_b_id: UUID = seeded["occ_b_id"]

        async with sf() as session:
            # Verify V2 command built from occ_a (2 due sources out of 3 in batch)
            occ_a = (
                await session.execute(
                    select(ScheduleOccurrence)
                    .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                    .where(ScheduleOccurrence.id == occ_a_id)
                )
            ).scalar_one()
            v2_a = _build_wo_create_command_payload(
                occ_a,
                schedule_code="PMS-A",
                batch_code="PMB-A",
            )
            assert v2_a.is_multi_checklist is True
            assert len(v2_a.checklist_sources) == len(
                {r.checklist_template_version_id for r in occ_a.checkpoint_rules}
            )
            assert [s.display_order for s in v2_a.checklist_sources] == list(
                range(1, len(v2_a.checklist_sources) + 1)
            )
            assert (
                v2_a.checklist_template_version_id
                == v2_a.checklist_sources[0].checklist_template_version_id
            )

            # Verify occ_b (single due Checklist out of 3 in batch) -> is_multi_checklist=False
            occ_b = (
                await session.execute(
                    select(ScheduleOccurrence)
                    .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                    .where(ScheduleOccurrence.id == occ_b_id)
                )
            ).scalar_one()
            v2_b = _build_wo_create_command_payload(
                occ_b,
                schedule_code="PMS-B",
                batch_code="PMB-B",
            )
            assert v2_b.is_multi_checklist is False
            assert len(v2_b.checklist_sources) == 1

            # Dispatch due occurrences -> stages pm.work_order.create.requested.v2 in outbox
            reconciler = PmReconciliationService(session)
            summary = await reconciler.dispatch_due_occurrences(batch_size=20)
            assert summary.dispatched_count >= 2

            # Seed an existing in-flight PENDING V1 outbox row (simulating pre-S3 upgrade queue)
            v1_pending = PmOutboxEvent(
                id=uuid4(),
                event_type="pm.work_order.create.requested.v1",
                event_version=1,
                aggregate_type="pm_occurrence",
                aggregate_id=str(uuid4()),
                organization_id=occ_a.organization_id,
                idempotency_key=f"legacy-v1:{uuid4()}",
                payload={"legacy_marker": "preserved_v1"},
                metadata_={"producer": "pm-scheduler", "event_version": 1},
                status=OutboxStatus.PENDING.value,
                available_at=datetime.now(timezone.utc) - timedelta(seconds=5),
            )
            session.add(v1_pending)
            await session.commit()

        # Outbox publisher claims and publishes BOTH V2 commands and legacy V1 pending rows
        pub = _RecordingPublisher()
        worker = PmOutboxPublisherWorker(sf, pub, settings, core_client=stub)
        published_cnt = await worker.process_cycle()
        assert published_cnt >= 3
        published_types = [rk for _, rk in pub.published]
        assert "pm.work_order.create.requested.v2" in published_types
        assert "pm.work_order.create.requested.v1" in published_types

        # Retry generation on occ_a (simulate GENERATION_FAILED -> manual retry)
        async with sf() as session:
            occ_a_row = (
                await session.execute(
                    select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_a_id)
                )
            ).scalar_one()
            orig_idem = occ_a_row.idempotency_key
            occ_a_row.status = OccurrenceStatus.GENERATION_FAILED.value
            await session.commit()

            reconciler = PmReconciliationService(session)
            retried = await reconciler.retry_occurrence_generation(
                organization_id=occ_a_row.organization_id,
                occurrence_id=occ_a_id,
                reason="Retry V2 test",
            )
            assert retried.generation_attempt_count == 2
            assert retried.idempotency_key == orig_idem

            retry_events = (
                await session.execute(
                    select(PmOutboxEvent)
                    .where(
                        PmOutboxEvent.aggregate_id == str(occ_a_id),
                        PmOutboxEvent.event_type == "pm.work_order.create.requested.v2",
                    )
                    .order_by(PmOutboxEvent.created_at.desc())
                )
            ).scalars().all()
            assert len(retry_events) == 2
            assert retry_events[0].event_version == 2
            assert retry_events[0].payload["idempotency_key"] == orig_idem
            assert retry_events[0].payload["is_multi_checklist"] is True

        # Reissue cancelled occurrence on occ_a -> preserves multi-Checklist provenance in V2
        async with sf() as session:
            occ_a_row = (
                await session.execute(
                    select(ScheduleOccurrence).where(ScheduleOccurrence.id == occ_a_id)
                )
            ).scalar_one()
            occ_a_row.status = OccurrenceStatus.CANCELLED.value
            occ_a_row.is_open = False
            await session.commit()

            reconciler = PmReconciliationService(session)
            reissued = await reconciler.reissue_cancelled_occurrence(
                organization_id=occ_a_row.organization_id,
                occurrence_id=occ_a_id,
                reason="Reissue V2 test",
            )
            assert reissued.id != occ_a_id
            assert reissued.idempotency_key != orig_idem
            assert reissued.is_multi_checklist is True

            reissued_outbox = (
                await session.execute(
                    select(PmOutboxEvent).where(
                        PmOutboxEvent.aggregate_id == str(reissued.id),
                        PmOutboxEvent.event_type == "pm.work_order.create.requested.v2",
                    )
                )
            ).scalar_one()
            assert reissued_outbox.payload["pm_occurrence_id"] == str(reissued.id)
            assert reissued_outbox.payload["is_multi_checklist"] is True
            assert len(reissued_outbox.payload["checklist_sources"]) == len(
                reissued.checklist_sources_snapshot
            )

            # Old cancelled occurrence rules are closed
            old_open = (
                await session.execute(
                    select(OccurrenceCheckpointRule).where(
                        OccurrenceCheckpointRule.occurrence_id == occ_a_id,
                        OccurrenceCheckpointRule.is_open.is_(True),
                    )
                )
            ).scalars().all()
            assert old_open == []
    finally:
        await engine.dispose()
