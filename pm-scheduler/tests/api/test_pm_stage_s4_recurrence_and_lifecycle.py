"""Stage S4 — PM Schedule Recurrence Boundaries, DST, Skip & Core Lifecycle Regression Tests."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictError
from app.modules.preventive_maintenance.domain.recurrence import (
    add_time_based_interval,
    compute_first_due_at,
    compute_missed_cycle_details,
    compute_next_due_after_skip,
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
from app.modules.preventive_maintenance.models.occurrence import ScheduleOccurrence
from app.modules.preventive_maintenance.schemas.events import (
    WorkOrderPmCancelledV1Payload,
    WorkOrderPmClosedV1Payload,
    WorkOrderPmCreatedV1Payload,
    WorkOrderPmVerifiedV1Payload,
)
from app.modules.preventive_maintenance.services.evaluation_service import PmEvaluationService
from app.modules.preventive_maintenance.services.reconciliation_service import (
    PmReconciliationService,
)
from tests.conftest import make_pm_test_settings


def test_stage_s4_recurrence_month_end_leap_year_and_dst_boundaries() -> None:
    """Verify DAY/WEEK/MONTH/YEAR, Jan 29/30/31 clamping, leap years, and DST transitions."""
    # 1. Month-end clamping: Jan 29, 30, 31 -> Feb 28 (non-leap 2026) & Feb 29 (leap 2024)
    for day in (29, 30, 31):
        due_non_leap = compute_first_due_at(
            effective_start_date=date(2026, 1, day),
            activated_at_utc=datetime(2026, 1, 1, tzinfo=timezone.utc),
            first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE,
            interval_value=1,
            interval_unit=IntervalUnit.MONTH,
            tz_name="UTC",
        )
        assert due_non_leap == datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc)

        due_leap = compute_first_due_at(
            effective_start_date=date(2024, 1, day),
            activated_at_utc=datetime(2024, 1, 1, tzinfo=timezone.utc),
            first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE,
            interval_value=1,
            interval_unit=IntervalUnit.MONTH,
            tz_name="UTC",
        )
        assert due_leap == datetime(2024, 2, 29, 0, 0, tzinfo=timezone.utc)

    # 2. Leap year Feb 29 + 1 YEAR -> Feb 28, + 4 YEAR -> Feb 29
    leap_base = datetime(2024, 2, 29, 8, 30, tzinfo=timezone.utc)
    assert add_time_based_interval(leap_base, 1, IntervalUnit.YEAR, "UTC") == datetime(
        2025, 2, 28, 8, 30, tzinfo=timezone.utc
    )
    assert add_time_based_interval(leap_base, 4, IntervalUnit.YEAR, "UTC") == datetime(
        2028, 2, 29, 8, 30, tzinfo=timezone.utc
    )

    # 3. DST spring-forward (America/New_York 2026-03-08 02:00 jumps to 03:00 EDT)
    ny = ZoneInfo("America/New_York")
    before_spring = datetime(2026, 3, 7, 9, 0, tzinfo=ny).astimezone(timezone.utc)
    after_spring = add_time_based_interval(
        before_spring, 1, IntervalUnit.DAY, "America/New_York"
    )
    assert after_spring.astimezone(ny).hour == 9
    assert after_spring.astimezone(ny).day == 8

    # Nonexistent 02:30 on 2026-03-08 shifts forward by 1h gap to 03:30 EDT
    base_0230 = datetime(2026, 3, 7, 2, 30, tzinfo=ny).astimezone(timezone.utc)
    shifted = add_time_based_interval(base_0230, 1, IntervalUnit.DAY, "America/New_York")
    assert shifted.astimezone(ny).hour == 3
    assert shifted.astimezone(ny).minute == 30

    # 4. DST fall-back (America/New_York 2026-11-01 01:30 selects fold=0 EDT)
    before_fall = datetime(2026, 10, 31, 1, 30, tzinfo=ny).astimezone(timezone.utc)
    fall_due = add_time_based_interval(before_fall, 1, IntervalUnit.DAY, "America/New_York")
    assert fall_due.astimezone(ny).fold == 0
    assert fall_due.astimezone(ny).hour == 1

    # 5. Option A Skip grid preservation across Jan 31 -> Feb 28 -> Mar 31
    anchor = datetime(2026, 1, 31, 0, 0, tzinfo=timezone.utc)
    feb_due = datetime(2026, 2, 28, 0, 0, tzinfo=timezone.utc)
    next_after_skip = compute_next_due_after_skip(
        rule_due_at_utc=feb_due,
        skipped_at_utc=datetime(2026, 3, 2, 10, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        tz_name="UTC",
        grid_anchor_utc=anchor,
    )
    assert next_after_skip == datetime(2026, 3, 31, 0, 0, tzinfo=timezone.utc)

    # 6. D9 overdue missed-cycle arithmetic
    missed, first_m, last_m = compute_missed_cycle_details(
        due_at_utc=datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc),
        reference_utc=datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc),
        interval_value=1,
        interval_unit=IntervalUnit.WEEK,
        tz_name="UTC",
    )
    assert missed == 2
    assert first_m == datetime(2026, 12, 8, 0, 0, tzinfo=timezone.utc)
    assert last_m == datetime(2026, 12, 15, 0, 0, tzinfo=timezone.utc)


@pytest.mark.anyio
async def test_stage_s4_due_boundaries_no_drift_and_out_of_order_idempotent_lifecycle(
    clean_pm_db: None,
) -> None:
    """Verify exact due boundary, repeated eval non-drift, Skip determinism, & Core lifecycle."""
    settings = make_pm_test_settings()
    engine = create_async_engine(settings.async_database_url, pool_size=1, max_overflow=1)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    org_id = uuid4()
    actor_id = uuid4()
    asset_id = uuid4()
    tpl_id, ver_id = uuid4(), uuid4()
    due_at = datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc)
    future_at = datetime(2026, 12, 25, 9, 0, tzinfo=timezone.utc)

    try:
        async with sf() as session:
            batch = AssignmentBatch(
                organization_id=org_id,
                batch_code="PMB-S4-001",
                name="Stage S4 Lifecycle Batch",
                checklist_template_id=tpl_id,
                checklist_template_version_id=ver_id,
                checklist_template_code_snapshot="CHK-S4",
                checklist_template_name_snapshot="Cleaning",
                checklist_version_number_snapshot=1,
                assignee_type=AssigneeType.TECHNICIAN.value,
                assignee_user_id=actor_id,
                effective_start_date=date(2026, 12, 9),
                status=BatchStatus.ACTIVE.value,
                created_by_user_id=actor_id,
                updated_by_user_id=actor_id,
            )
            session.add(batch)
            await session.flush()
            session.add(
                AssignmentBatchChecklistSource(
                    assignment_batch_id=batch.id,
                    organization_id=org_id,
                    checklist_template_id=tpl_id,
                    checklist_template_version_id=ver_id,
                    checklist_template_code_snapshot="CHK-S4",
                    checklist_template_name_snapshot="Cleaning",
                    checklist_version_number_snapshot=1,
                    display_order=1,
                )
            )
            sched = PmSchedule(
                organization_id=org_id,
                schedule_code="PMS-S4-001",
                assignment_batch_id=batch.id,
                asset_id=asset_id,
                asset_code_snapshot="AST-S4",
                asset_name_snapshot="Press S4",
                checklist_template_id=tpl_id,
                checklist_template_version_id=ver_id,
                checklist_template_code_snapshot="CHK-S4",
                checklist_template_name_snapshot="Cleaning",
                checklist_version_number_snapshot=1,
                assignee_type=AssigneeType.TECHNICIAN.value,
                assignee_user_id=actor_id,
                effective_start_date=date(2026, 12, 9),
                timezone="UTC",
                first_due_mode=FirstDueMode.INTERVAL_AFTER_EFFECTIVE.value,
                next_evaluation_due_at=due_at,
                status=ScheduleStatus.ACTIVE.value,
                created_by_user_id=actor_id,
                updated_by_user_id=actor_id,
            )
            session.add(sched)
            await session.flush()
            session.add(
                AssignmentBatchAsset(
                    assignment_batch_id=batch.id,
                    organization_id=org_id,
                    asset_id=asset_id,
                    validation_status=BatchAssetValidationStatus.VALID.value,
                    activation_status=BatchAssetActivationStatus.ACTIVE.value,
                    pm_schedule_id=sched.id,
                )
            )
            r_due = ScheduleCheckpointRule(
                organization_id=org_id,
                pm_schedule_id=sched.id,
                checklist_template_id=tpl_id,
                checklist_template_version_id=ver_id,
                checklist_template_code_snapshot="CHK-S4",
                checklist_template_name_snapshot="Cleaning",
                checklist_version_number_snapshot=1,
                template_group_id=ver_id,
                template_checkpoint_id=uuid4(),
                checkpoint_code_snapshot="CP-DUE",
                group_name_snapshot="Cleaning",
                prompt_snapshot="Due rule",
                response_type_snapshot="BOOLEAN",
                is_required_snapshot=True,
                display_order=1,
                frequency_type=FrequencyType.TIME_BASED.value,
                interval_value=1,
                interval_unit=IntervalUnit.DAY.value,
                next_due_at=due_at,
                created_by_user_id=actor_id,
                updated_by_user_id=actor_id,
            )
            r_future = ScheduleCheckpointRule(
                organization_id=org_id,
                pm_schedule_id=sched.id,
                checklist_template_id=tpl_id,
                checklist_template_version_id=ver_id,
                checklist_template_code_snapshot="CHK-S4",
                checklist_template_name_snapshot="Cleaning",
                checklist_version_number_snapshot=1,
                template_group_id=ver_id,
                template_checkpoint_id=uuid4(),
                checkpoint_code_snapshot="CP-FUT",
                group_name_snapshot="Cleaning",
                prompt_snapshot="Future rule",
                response_type_snapshot="BOOLEAN",
                is_required_snapshot=False,
                display_order=2,
                frequency_type=FrequencyType.TIME_BASED.value,
                interval_value=30,
                interval_unit=IntervalUnit.DAY.value,
                next_due_at=future_at,
                created_by_user_id=actor_id,
                updated_by_user_id=actor_id,
            )
            session.add_all([r_due, r_future])
            await session.commit()
            sched_id = sched.id
            r_due_id = r_due.id
            r_future_id = r_future.id

        # 1. 1 second BEFORE due_at -> 0 occurrences
        async with sf() as session:
            before_due = due_at - timedelta(seconds=1)
            s1 = await PmEvaluationService(session, clock=lambda: before_due).evaluate_due_batch(
                evaluation_at=before_due
            )
            assert s1.occurrences_created == 0

        # 2. Exactly AT due_at -> 1 occurrence with ONLY r_due
        async with sf() as session:
            s2 = await PmEvaluationService(session, clock=lambda: due_at).evaluate_due_batch(
                evaluation_at=due_at
            )
            assert s2.occurrences_created == 1

        # 3. Repeated evaluation 1 hour AFTER due_at -> 0 duplicates
        async with sf() as session:
            after_due = due_at + timedelta(hours=1)
            s3 = await PmEvaluationService(session, clock=lambda: after_due).evaluate_due_batch(
                evaluation_at=after_due
            )
            assert s3.occurrences_created == 0

            occ = (
                await session.execute(
                    select(ScheduleOccurrence)
                    .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                    .where(ScheduleOccurrence.pm_schedule_id == sched_id)
                )
            ).scalar_one()
            assert len(occ.checkpoint_rules) == 1
            assert occ.checkpoint_rules[0].schedule_checkpoint_rule_id == r_due_id
            occ_id = occ.id

        # 4. Out-of-order & duplicate Core events:
        #    - Closed with requires_verification=True MUST reject
        #    - Verified advances once; duplicate Verified is idempotent; late Created ignored
        wo_id = uuid4()
        verified_at = datetime(2026, 12, 10, 14, 0, tzinfo=timezone.utc)
        async with sf() as session:
            rec = PmReconciliationService(session)
            with pytest.raises(ConflictError):
                await rec.apply_work_order_closed(
                    WorkOrderPmClosedV1Payload.model_construct(
                        organization_id=org_id,
                        work_order_id=wo_id,
                        work_order_number="WO-S4-1",
                        pm_occurrence_id=occ_id,
                        pm_schedule_id=sched_id,
                        pm_assignment_batch_id=batch.id,
                        asset_id=asset_id,
                        requires_verification=True,
                        closed_at=verified_at,
                    )
                )

            # Actually verify with WorkOrderPmVerifiedV1Payload
            await rec.apply_work_order_verified(
                WorkOrderPmVerifiedV1Payload(
                    organization_id=org_id,
                    work_order_id=wo_id,
                    work_order_number="WO-S4-1",
                    pm_occurrence_id=occ_id,
                    pm_schedule_id=sched_id,
                    pm_assignment_batch_id=batch.id,
                    asset_id=asset_id,
                    requires_verification=True,
                    verified_at=verified_at,
                ),
                commit=True,
            )

            # Duplicate Verified -> idempotent, no double advance
            await rec.apply_work_order_verified(
                WorkOrderPmVerifiedV1Payload(
                    organization_id=org_id,
                    work_order_id=wo_id,
                    work_order_number="WO-S4-1",
                    pm_occurrence_id=occ_id,
                    pm_schedule_id=sched_id,
                    pm_assignment_batch_id=batch.id,
                    asset_id=asset_id,
                    requires_verification=True,
                    verified_at=verified_at + timedelta(hours=5),
                ),
                commit=True,
            )

            # Late out-of-order Created -> does NOT revert COMPLETED occurrence
            occ_after_late_created = await rec.apply_work_order_created(
                WorkOrderPmCreatedV1Payload(
                    organization_id=org_id,
                    work_order_id=wo_id,
                    work_order_number="WO-S4-1",
                    work_order_status="OPEN",
                    requires_verification=True,
                    pm_occurrence_id=occ_id,
                    pm_schedule_id=sched_id,
                    pm_assignment_batch_id=batch.id,
                    idempotency_key=occ.idempotency_key,
                    asset_id=asset_id,
                    created_at=due_at,
                ),
                commit=True,
            )
            assert occ_after_late_created is not None
            assert occ_after_late_created.status == OccurrenceStatus.COMPLETED.value

            # Late Cancelled -> does NOT revert COMPLETED occurrence
            occ_after_late_cancel = await rec.apply_work_order_cancelled(
                WorkOrderPmCancelledV1Payload(
                    organization_id=org_id,
                    work_order_id=wo_id,
                    work_order_number="WO-S4-1",
                    pm_occurrence_id=occ_id,
                    pm_schedule_id=sched_id,
                    pm_assignment_batch_id=batch.id,
                    asset_id=asset_id,
                    cancelled_at=verified_at,
                    cancellation_reason="Late",
                ),
                commit=True,
            )
            assert occ_after_late_cancel is not None
            assert occ_after_late_cancel.status == OccurrenceStatus.COMPLETED.value

            rules = (
                await session.execute(
                    select(ScheduleCheckpointRule).where(
                        ScheduleCheckpointRule.pm_schedule_id == sched_id
                    )
                )
            ).scalars().all()
            by_id = {r.id: r for r in rules}
            assert by_id[r_due_id].last_completed_at == verified_at
            assert by_id[r_due_id].next_due_at == verified_at + timedelta(days=1)
            # Future rule untouched!
            assert by_id[r_future_id].last_completed_at is None
            assert by_id[r_future_id].next_due_at == future_at
    finally:
        await engine.dispose()
