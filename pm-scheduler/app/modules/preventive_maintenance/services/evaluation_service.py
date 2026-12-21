"""Durable PM Due Evaluation, Occurrence Creation, D9 Catch-Up & Recurrence Advancement.

Core invariants enforced:
1. Single captured UTC ``evaluation_at`` per evaluation cycle (injectable clock for tests).
2. Schedule-first locking (``FOR UPDATE SKIP LOCKED`` in worker ticks; ``FOR UPDATE`` in
   resume and completion advancement) serializes all state mutations for one asset schedule.
3. Multiple due rules on the same asset at ``evaluation_at`` group into ONE occurrence
   with ``due_at = MIN(rule.next_due_at)`` (DG-4), while each membership row preserves its
   exact ``rule_due_at`` and all 7 Phase 2.1 configuration fields.
4. Rules already represented by an open occurrence are excluded from new membership (D9
   rule #1, backed by PostgreSQL partial unique index ``uq_occ_cp_rules_single_open_per_rule``).
5. Parent occurrence, checkpoint membership, skipped-cycle records, and transactional
   ``pm.outbox_events`` (``pm.occurrence.created.v1``, DG-6) commit in one atomic transaction.
6. Zero external HTTP or AMQP I/O is ever performed while holding database locks.
"""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from uuid import UUID, uuid4

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.preventive_maintenance.code_generator import generate_occurrence_code
from app.modules.preventive_maintenance.domain.recurrence import (
    compute_missed_cycle_details,
    compute_next_due_after_skip,
    resolve_rule_grid_anchor_utc,
    shift_to_next_working_day,
    validate_iana_timezone,
)
from app.modules.preventive_maintenance.enums import (
    FirstDueMode,
    OccurrenceStatus,
    OccurrenceTriggerReason,
    OutboxStatus,
    ScheduleStatus,
    SkippedCycleReason,
)
from app.modules.preventive_maintenance.exceptions import (
    OccurrenceNotFoundError,
    RecurrenceCalculationError,
)
from app.modules.preventive_maintenance.models.assignment import PmSchedule, ScheduleCheckpointRule
from app.modules.preventive_maintenance.models.occurrence import (
    OccurrenceCheckpointRule,
    PmOutboxEvent,
    ScheduleOccurrence,
    ScheduleSkippedCycle,
)
from app.modules.preventive_maintenance.repositories.occurrence_repository import (
    PmOccurrenceRepository,
)
from app.modules.preventive_maintenance.schemas.occurrence import PmOccurrenceCreatedV1Payload

logger = structlog.get_logger(__name__)

ClockFn = Callable[[], datetime]


def _default_utc_clock() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise RecurrenceCalculationError("Timestamp must be timezone-aware (naive rejected).")
    return dt.astimezone(timezone.utc)


def compute_next_evaluation_due_at(
    rules: list[ScheduleCheckpointRule],
    open_rule_ids: set[UUID],
) -> datetime | None:
    """Return earliest ``next_due_at`` across active rules not represented by an open occurrence."""
    candidates = [
        r.next_due_at
        for r in rules
        if r.is_active and r.next_due_at is not None and r.id not in open_rule_ids
    ]
    return min(candidates) if candidates else None


def build_checklist_sources_snapshot(
    due_rules: list[ScheduleCheckpointRule],
) -> tuple[list[dict[str, object]], ScheduleCheckpointRule]:
    """Build deterministic ordered ``checklist_sources_snapshot`` from actual due rules."""
    grouped: dict[tuple[UUID, UUID], tuple[int, ScheduleCheckpointRule]] = {}
    for r in due_rules:
        key = (r.checklist_template_id, r.checklist_template_version_id)
        existing = grouped.get(key)
        if existing is None or r.display_order < existing[0]:
            grouped[key] = (r.display_order, r)

    ordered = sorted(
        grouped.values(),
        key=lambda item: (item[0], str(item[1].checklist_template_version_id)),
    )
    sources: list[dict[str, object]] = [
        {
            "checklist_template_id": str(rule.checklist_template_id),
            "checklist_template_version_id": str(rule.checklist_template_version_id),
            "checklist_template_code": rule.checklist_template_code_snapshot,
            "checklist_template_name": rule.checklist_template_name_snapshot,
            "checklist_version_number": rule.checklist_version_number_snapshot,
            "display_order": idx,
        }
        for idx, (_min_ord, rule) in enumerate(ordered, start=1)
    ]
    return sources, ordered[0][1]


def build_occurrence_keys(
    *,
    schedule_id: UUID,
    min_due_at: datetime,
    due_rules: list[ScheduleCheckpointRule],
) -> tuple[str, str]:
    """Build deterministic ``(occurrence_key, idempotency_key)`` from schedule & due rule set."""
    min_utc = _normalize_utc(min_due_at)
    sorted_parts = sorted(
        f"{r.id}:{_normalize_utc(r.next_due_at).isoformat()}"
        for r in due_rules
        if r.next_due_at is not None
    )
    digest = hashlib.sha256(",".join(sorted_parts).encode("utf-8")).hexdigest()[:24]
    occ_key = f"occ:{schedule_id}:{min_utc.strftime('%Y%m%dT%H%M%SZ')}:{digest}"
    idempotency_key = f"pm:{schedule_id}:{occ_key}"
    return occ_key, idempotency_key


@dataclass(frozen=True)
class EvaluationCycleSummary:
    """Outcome counters for a single durable evaluator polling cycle."""

    evaluation_at: datetime
    claimed_schedules: int
    occurrences_created: int
    skipped_cycle_records_created: int
    failed_schedules: int


class PmEvaluationService:
    """Coordinates durable due evaluation, occurrence creation, and completion advancement."""

    def __init__(
        self,
        session: AsyncSession,
        *,
        clock: ClockFn | None = None,
    ) -> None:
        self.session = session
        self.repo = PmOccurrenceRepository(session)
        self.clock: ClockFn = clock or _default_utc_clock

    async def evaluate_schedule_locked(
        self,
        *,
        schedule: PmSchedule,
        evaluation_at: datetime,
        trigger_reason: OccurrenceTriggerReason = OccurrenceTriggerReason.SCHEDULED,
        skipped_reason: SkippedCycleReason = SkippedCycleReason.WORKER_DOWNTIME,
        correlation_id: str | None = None,
    ) -> tuple[ScheduleOccurrence | None, int]:
        """Evaluate an already-locked ``PmSchedule`` inside the caller's active transaction.

        Returns ``(created_occurrence_or_none, skipped_cycle_records_created)``.
        Caller owns commit/rollback.
        """
        eval_utc = _normalize_utc(evaluation_at)
        if schedule.status != ScheduleStatus.ACTIVE.value:
            return None, 0

        active_rules = [
            r for r in schedule.checkpoint_rules if r.is_active and r.next_due_at is not None
        ]
        working_days = await self.repo.get_organization_working_days(schedule.organization_id)
        open_rule_cycles = await self.repo.get_open_rule_cycles_for_schedule(schedule.id)

        due_rules_with_open: list[ScheduleCheckpointRule] = []
        eligible_due_rules: list[ScheduleCheckpointRule] = []
        for rule in active_rules:
            assert rule.next_due_at is not None
            rule_due_norm = _normalize_utc(rule.next_due_at)
            shifted_due = shift_to_next_working_day(rule_due_norm, schedule.timezone, working_days)
            if shifted_due != rule_due_norm:
                rule.next_due_at = shifted_due
                rule_due_norm = shifted_due
            if rule_due_norm <= eval_utc:
                if (rule.id, rule_due_norm) in open_rule_cycles:
                    due_rules_with_open.append(rule)
                else:
                    eligible_due_rules.append(rule)

        skipped_records_created = 0

        # Record missed cycles on rules already blocked by an open occurrence when resuming
        if trigger_reason == OccurrenceTriggerReason.CATCH_UP_RESUME:
            for open_rule in due_rules_with_open:
                assert open_rule.next_due_at is not None
                ref_base = open_rule.last_missed_at or open_rule.next_due_at
                missed, _first_missed, last_missed_boundary = compute_missed_cycle_details(
                    due_at_utc=ref_base,
                    reference_utc=eval_utc,
                    interval_value=open_rule.interval_value,
                    interval_unit=open_rule.interval_unit,
                    tz_name=schedule.timezone,
                )
                if missed >= 1 and last_missed_boundary is not None:
                    self.session.add(
                        ScheduleSkippedCycle(
                            organization_id=schedule.organization_id,
                            pm_schedule_id=schedule.id,
                            schedule_checkpoint_rule_id=open_rule.id,
                            missed_due_at=open_rule.next_due_at,
                            detected_at=eval_utc,
                            skipped_cycle_count=missed,
                            reason=SkippedCycleReason.OPEN_OCCURRENCE_ACTIVE.value,
                            catchup_occurrence_id=None,
                        )
                    )
                    open_rule.missed_cycles_count += missed
                    open_rule.last_missed_at = last_missed_boundary
                    schedule.missed_cycles_total += missed
                    skipped_records_created += 1

        if not eligible_due_rules:
            schedule.last_evaluated_at = eval_utc
            schedule.next_evaluation_due_at = compute_next_evaluation_due_at(active_rules, set())
            return None, skipped_records_created

        eligible_due_rules.sort(key=lambda r: (r.display_order, str(r.id)))
        min_due_at = min(_normalize_utc(r.next_due_at) for r in eligible_due_rules if r.next_due_at)

        effective_trigger = trigger_reason
        if (
            trigger_reason == OccurrenceTriggerReason.SCHEDULED
            and schedule.first_due_mode == FirstDueMode.IMMEDIATE.value
            and all(
                r.last_completed_at is None
                and r.first_due_at is not None
                and r.next_due_at is not None
                and _normalize_utc(r.first_due_at) == _normalize_utc(r.next_due_at)
                for r in eligible_due_rules
            )
        ):
            effective_trigger = OccurrenceTriggerReason.IMMEDIATE_ACTIVATION

        occurrence_key, idempotency_key = build_occurrence_keys(
            schedule_id=schedule.id,
            min_due_at=min_due_at,
            due_rules=eligible_due_rules,
        )
        occurrence_code = await generate_occurrence_code(self.session)
        corr_id = correlation_id or str(uuid4())

        config_snapshot = {
            "assignment_batch_id": str(schedule.assignment_batch_id),
            "pm_schedule_id": str(schedule.id),
            "schedule_code": schedule.schedule_code,
            "config_version": schedule.config_version,
            "first_due_mode": schedule.first_due_mode,
            "effective_start_date": schedule.effective_start_date.isoformat(),
            "timezone": schedule.timezone,
            "timezone_source": schedule.timezone_source,
            "asset_id": str(schedule.asset_id),
            "asset_code_snapshot": schedule.asset_code_snapshot,
            "asset_name_snapshot": schedule.asset_name_snapshot,
            "location_id_snapshot": (
                str(schedule.location_id_snapshot) if schedule.location_id_snapshot else None
            ),
            "checklist_template_id": str(schedule.checklist_template_id),
            "checklist_template_version_id": str(schedule.checklist_template_version_id),
            "checklist_template_code_snapshot": schedule.checklist_template_code_snapshot,
            "checklist_template_name_snapshot": schedule.checklist_template_name_snapshot,
            "checklist_version_number_snapshot": schedule.checklist_version_number_snapshot,
            "assignee_type": schedule.assignee_type,
            "assignee_user_id": (
                str(schedule.assignee_user_id) if schedule.assignee_user_id else None
            ),
            "assignee_team_id": (
                str(schedule.assignee_team_id) if schedule.assignee_team_id else None
            ),
            "assignee_name_snapshot": schedule.assignee_name_snapshot,
        }

        sources_snapshot, primary_source_rule = build_checklist_sources_snapshot(eligible_due_rules)
        is_multi_checklist = len(sources_snapshot) > 1

        occurrence = ScheduleOccurrence(
            occurrence_code=occurrence_code,
            organization_id=schedule.organization_id,
            assignment_batch_id=schedule.assignment_batch_id,
            pm_schedule_id=schedule.id,
            asset_id=schedule.asset_id,
            asset_code_snapshot=schedule.asset_code_snapshot,
            asset_name_snapshot=schedule.asset_name_snapshot,
            location_id_snapshot=schedule.location_id_snapshot,
            checklist_template_id=primary_source_rule.checklist_template_id,
            checklist_template_version_id=primary_source_rule.checklist_template_version_id,
            checklist_template_code_snapshot=primary_source_rule.checklist_template_code_snapshot,
            checklist_template_name_snapshot=primary_source_rule.checklist_template_name_snapshot,
            checklist_version_number_snapshot=(
                primary_source_rule.checklist_version_number_snapshot
            ),
            is_multi_checklist=is_multi_checklist,
            checklist_sources_snapshot=sources_snapshot,
            assignee_type=schedule.assignee_type,
            assignee_user_id=schedule.assignee_user_id,
            assignee_team_id=schedule.assignee_team_id,
            assignee_name_snapshot=schedule.assignee_name_snapshot,
            occurrence_key=occurrence_key,
            idempotency_key=idempotency_key,
            due_at=min_due_at,
            evaluated_at=eval_utc,
            timezone_snapshot=schedule.timezone,
            trigger_reason=effective_trigger.value,
            status=OccurrenceStatus.DUE.value,
            is_open=True,
            schedule_config_snapshot=config_snapshot,
            correlation_id=corr_id,
        )
        self.session.add(occurrence)
        await self.session.flush()

        schedule_tz = validate_iana_timezone(schedule.timezone)
        today_local_start_utc = datetime.combine(
            eval_utc.astimezone(schedule_tz).date(),
            time(0, 0, 0),
            tzinfo=schedule_tz,
        ).astimezone(timezone.utc)

        for rule in eligible_due_rules:
            assert rule.next_due_at is not None
            rule_due_utc = _normalize_utc(rule.next_due_at)
            # When catching up on a past-day cycle, cap reference before today's midnight
            # so today's 08:00 AM cycle is never skipped over.
            advance_ref_utc = (
                today_local_start_utc - timedelta(seconds=1)
                if rule_due_utc < today_local_start_utc
                else eval_utc
            )
            membership = OccurrenceCheckpointRule(
                organization_id=schedule.organization_id,
                occurrence_id=occurrence.id,
                pm_schedule_id=schedule.id,
                schedule_checkpoint_rule_id=rule.id,
                checklist_template_id=rule.checklist_template_id,
                checklist_template_version_id=rule.checklist_template_version_id,
                checklist_template_code_snapshot=rule.checklist_template_code_snapshot,
                checklist_template_name_snapshot=rule.checklist_template_name_snapshot,
                checklist_version_number_snapshot=rule.checklist_version_number_snapshot,
                template_group_id=rule.template_group_id,
                template_checkpoint_id=rule.template_checkpoint_id,
                checkpoint_code_snapshot=rule.checkpoint_code_snapshot,
                group_name_snapshot=rule.group_name_snapshot,
                prompt_snapshot=rule.prompt_snapshot,
                response_type_snapshot=rule.response_type_snapshot,
                is_required_snapshot=rule.is_required_snapshot,
                instructions_snapshot=rule.instructions_snapshot,
                unit_snapshot=rule.unit_snapshot,
                expected_value_snapshot=rule.expected_value_snapshot,
                display_order=rule.display_order,
                frequency_type=rule.frequency_type,
                interval_value=rule.interval_value,
                interval_unit=rule.interval_unit,
                photo_evidence_policy=rule.photo_evidence_policy,
                video_evidence_policy=rule.video_evidence_policy,
                document_evidence_policy=rule.document_evidence_policy,
                rule_due_at=rule_due_utc,
                is_open=True,
            )
            self.session.add(membership)

            # D9: Count historical cycles in (rule_due_utc, advance_ref_utc]
            missed, _first_missed, last_missed_boundary = compute_missed_cycle_details(
                due_at_utc=rule_due_utc,
                reference_utc=advance_ref_utc,
                interval_value=rule.interval_value,
                interval_unit=rule.interval_unit,
                tz_name=schedule.timezone,
            )
            if missed >= 1 and last_missed_boundary is not None:
                self.session.add(
                    ScheduleSkippedCycle(
                        organization_id=schedule.organization_id,
                        pm_schedule_id=schedule.id,
                        schedule_checkpoint_rule_id=rule.id,
                        missed_due_at=rule_due_utc,
                        detected_at=eval_utc,
                        skipped_cycle_count=missed,
                        reason=skipped_reason.value,
                        catchup_occurrence_id=occurrence.id,
                    )
                )
                rule.missed_cycles_count += missed
                rule.last_missed_at = last_missed_boundary
                rule.last_catchup_at = eval_utc
                schedule.missed_cycles_total += missed
                skipped_records_created += 1

            # Advance rule.next_due_at to the next scheduled cycle so subsequent days
            # generate independently even while this occurrence/Work Order remains open.
            grid_anchor = resolve_rule_grid_anchor_utc(
                effective_start_date=schedule.effective_start_date,
                first_due_mode=schedule.first_due_mode,
                first_due_at_utc=rule.first_due_at,
                last_completed_at_utc=rule.last_completed_at,
                rule_due_at_utc=rule_due_utc,
                tz_name=schedule.timezone,
            )
            rule.next_due_at = compute_next_due_after_skip(
                rule_due_at_utc=rule_due_utc,
                skipped_at_utc=advance_ref_utc,
                interval_value=rule.interval_value,
                interval_unit=rule.interval_unit,
                tz_name=schedule.timezone,
                grid_anchor_utc=grid_anchor,
                frequency_type=rule.frequency_type,
                working_days=working_days,
            )

        # Stage durable transactional outbox event using MaintOps EventEnvelope contract (DG-6)
        payload_model = PmOccurrenceCreatedV1Payload(
            occurrence_id=occurrence.id,
            occurrence_code=occurrence.occurrence_code,
            occurrence_key=occurrence.occurrence_key,
            idempotency_key=occurrence.idempotency_key,
            assignment_batch_id=occurrence.assignment_batch_id,
            pm_schedule_id=occurrence.pm_schedule_id,
            organization_id=occurrence.organization_id,
            asset_id=occurrence.asset_id,
            location_id_snapshot=occurrence.location_id_snapshot,
            checklist_template_id=occurrence.checklist_template_id,
            checklist_template_version_id=occurrence.checklist_template_version_id,
            assignee_type=occurrence.assignee_type,
            assignee_user_id=occurrence.assignee_user_id,
            assignee_team_id=occurrence.assignee_team_id,
            due_at=occurrence.due_at,
            evaluated_at=occurrence.evaluated_at,
            timezone_snapshot=occurrence.timezone_snapshot,
            trigger_reason=occurrence.trigger_reason,
            checkpoint_count=len(eligible_due_rules),
            schedule_checkpoint_rule_ids=[r.id for r in eligible_due_rules],
        )
        outbox_event = PmOutboxEvent(
            event_type="pm.occurrence.created.v1",
            event_version=1,
            aggregate_type="pm_occurrence",
            aggregate_id=str(occurrence.id),
            organization_id=occurrence.organization_id,
            idempotency_key=occurrence.idempotency_key,
            payload=payload_model.model_dump(mode="json"),
            metadata_={
                "producer": "pm-scheduler",
                "event_version": 1,
                "trigger_reason": occurrence.trigger_reason,
            },
            correlation_id=corr_id,
            causation_id=str(schedule.id),
            status=OutboxStatus.PENDING.value,
        )
        self.session.add(outbox_event)

        schedule.last_evaluated_at = eval_utc
        schedule.next_evaluation_due_at = compute_next_evaluation_due_at(active_rules, set())
        await self.session.flush()

        logger.info(
            "PM occurrence created",
            occurrence_id=str(occurrence.id),
            occurrence_code=occurrence.occurrence_code,
            pm_schedule_id=str(schedule.id),
            asset_id=str(schedule.asset_id),
            checkpoint_count=len(eligible_due_rules),
            due_at=occurrence.due_at.isoformat(),
            trigger_reason=occurrence.trigger_reason,
            skipped_records=skipped_records_created,
        )
        return occurrence, skipped_records_created

    async def evaluate_due_batch(
        self,
        *,
        evaluation_at: datetime | None = None,
        batch_size: int = 50,
        correlation_id: str | None = None,
    ) -> EvaluationCycleSummary:
        """Claim and atomically evaluate up to ``batch_size`` due ACTIVE schedules.

        Uses ``SELECT ... FOR UPDATE SKIP LOCKED`` so concurrent worker processes claim
        disjoint schedule sets and never duplicate occurrences. Each schedule runs inside
        a PostgreSQL SAVEPOINT so one unexpected failure cannot corrupt sibling schedules.
        """
        eval_utc = _normalize_utc(evaluation_at) if evaluation_at is not None else self.clock()
        occurrences_created = 0
        skipped_created = 0
        failed_schedules = 0

        async with self.session.begin():
            schedules = await self.repo.claim_due_schedules(
                evaluation_at=eval_utc,
                batch_size=batch_size,
            )
            claimed_count = len(schedules)
            for sched in schedules:
                sched_id_str = str(sched.id)
                sched_code_str = sched.schedule_code
                try:
                    async with self.session.begin_nested():
                        occ, skipped_cnt = await self.evaluate_schedule_locked(
                            schedule=sched,
                            evaluation_at=eval_utc,
                            trigger_reason=OccurrenceTriggerReason.SCHEDULED,
                            skipped_reason=SkippedCycleReason.WORKER_DOWNTIME,
                            correlation_id=correlation_id,
                        )
                        if occ is not None:
                            occurrences_created += 1
                        skipped_created += skipped_cnt
                except Exception:
                    failed_schedules += 1
                    logger.exception(
                        "Failed evaluating PM schedule; rolled back schedule savepoint",
                        pm_schedule_id=sched_id_str,
                        schedule_code=sched_code_str,
                    )

        return EvaluationCycleSummary(
            evaluation_at=eval_utc,
            claimed_schedules=claimed_count,
            occurrences_created=occurrences_created,
            skipped_cycle_records_created=skipped_created,
            failed_schedules=failed_schedules,
        )

    # ── Completion-Based Rolling Recurrence Advancement (Internal Domain Op) ──

    async def advance_rules_for_occurrence_completion(
        self,
        *,
        occurrence_id: UUID,
        qualifying_completion_at_utc: datetime,
        commit: bool = True,
    ) -> ScheduleOccurrence:
        """Advance ONLY the checkpoint rules included in ``occurrence_id`` upon qualifying
        completion (Phase 4 Core VERIFIED/CLOSED event consumer target; NOT a public API).

        Serializes on the parent ``PmSchedule`` row via ``SELECT ... FOR UPDATE``.
        Idempotent when invoked repeatedly for an already-COMPLETED occurrence.
        """
        completion_utc = _normalize_utc(qualifying_completion_at_utc)

        occ_lookup = await self.repo.get_occurrence_by_id_internal(occurrence_id)
        if occ_lookup is None:
            raise OccurrenceNotFoundError(f"PM occurrence '{occurrence_id}' was not found.")

        schedule = await self.repo.get_schedule_for_update(occ_lookup.pm_schedule_id)
        if schedule is None:
            raise OccurrenceNotFoundError(
                f"Parent PM schedule for occurrence '{occurrence_id}' was not found."
            )

        occurrence = await self.repo.get_occurrence_by_id_internal(occurrence_id)
        if occurrence is None:
            raise OccurrenceNotFoundError(f"PM occurrence '{occurrence_id}' was not found.")

        # Idempotent retry guard
        if occurrence.status == OccurrenceStatus.COMPLETED.value and not occurrence.is_open:
            return occurrence
        if occurrence.status in (OccurrenceStatus.CANCELLED.value, OccurrenceStatus.SKIPPED.value):
            raise RecurrenceCalculationError(
                f"Cannot advance recurrence for non-completable occurrence '{occurrence_id}' "
                f"in status '{occurrence.status}'."
            )

        rules_by_id = {r.id: r for r in schedule.checkpoint_rules}
        working_days = await self.repo.get_organization_working_days(schedule.organization_id)
        included_rule_ids: set[UUID] = set()
        for occ_rule in occurrence.checkpoint_rules:
            included_rule_ids.add(occ_rule.schedule_checkpoint_rule_id)
            occ_rule.is_open = False
            sched_rule = rules_by_id.get(occ_rule.schedule_checkpoint_rule_id)
            if sched_rule is not None:
                if (
                    sched_rule.last_completed_at is None
                    or completion_utc > _normalize_utc(sched_rule.last_completed_at)
                ):
                    sched_rule.last_completed_at = completion_utc
                sched_rule.last_missed_at = None
                rule_due_utc = _normalize_utc(occ_rule.rule_due_at)
                if (
                    sched_rule.next_due_at is None
                    or _normalize_utc(sched_rule.next_due_at) <= rule_due_utc
                ):
                    grid_anchor = resolve_rule_grid_anchor_utc(
                        effective_start_date=schedule.effective_start_date,
                        first_due_mode=schedule.first_due_mode,
                        first_due_at_utc=sched_rule.first_due_at,
                        last_completed_at_utc=sched_rule.last_completed_at,
                        rule_due_at_utc=rule_due_utc,
                        tz_name=schedule.timezone,
                    )
                    sched_rule.next_due_at = compute_next_due_after_skip(
                        rule_due_at_utc=rule_due_utc,
                        skipped_at_utc=max(completion_utc, rule_due_utc),
                        interval_value=sched_rule.interval_value,
                        interval_unit=sched_rule.interval_unit,
                        tz_name=schedule.timezone,
                        grid_anchor_utc=grid_anchor,
                        frequency_type=sched_rule.frequency_type,
                        working_days=working_days,
                    )

        now_utc = self.clock()
        occurrence.status = OccurrenceStatus.COMPLETED.value
        occurrence.is_open = False
        occurrence.completed_at = completion_utc
        occurrence.updated_at = now_utc

        await self.session.flush()
        schedule.next_evaluation_due_at = compute_next_evaluation_due_at(
            list(schedule.checkpoint_rules),
            set(),
        )
        if commit:
            await self.session.commit()
        else:
            await self.session.flush()

        logger.info(
            "Advanced PM checkpoint rules on qualifying occurrence completion",
            occurrence_id=str(occurrence.id),
            pm_schedule_id=str(schedule.id),
            advanced_rule_count=len(included_rule_ids),
            qualifying_completion_at=completion_utc.isoformat(),
        )
        return occurrence
