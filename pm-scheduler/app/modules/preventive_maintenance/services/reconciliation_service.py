"""Phase 4 PM Occurrence Dispatch, Core Lifecycle Event Handling, Reissue & Reconciliation.

Owns all PM Scheduler state transitions across the Core Work Order boundary:
1. ``dispatch_due_occurrences``: atomically transitions DUE occurrences (both legacy Phase 3
   and newly evaluated Phase 4 occurrences) to ``GENERATION_REQUESTED``, stages
   ``pm.work_order.create.requested.v1`` in ``pm.outbox_events``, and marks superseded
   ``pm.occurrence.created.v1`` rows as ``SUPERSEDED`` (OD-4.3).
2. ``apply_work_order_created`` / ``apply_work_order_generation_rejected`` /
   ``apply_work_order_verified`` / ``apply_work_order_closed`` / ``apply_work_order_cancelled``:
   strictly schedule-locked, idempotent inbound Core lifecycle handlers.
3. ``reconcile_stale_generation_requests``: calls Core ``POST /internal/work-orders/pm-lookup``
   OUTSIDE DB transactions (zero HTTP I/O under DB locks) and heals stuck occurrences.
4. ``retry_occurrence_generation``: authorized manual retry preserving occurrence ID and
   original ``idempotency_key`` (OD-4.4).
5. ``reissue_cancelled_occurrence``: authorized replacement occurrence creation for a
   ``CANCELLED`` occurrence holding open checkpoint obligations (OD-4.4).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Literal
from uuid import UUID, uuid4

import structlog
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictError
from app.integrations.core_domain.client import CoreDomainClient
from app.modules.preventive_maintenance.code_generator import generate_occurrence_code
from app.modules.preventive_maintenance.domain.recurrence import (
    compute_missed_cycle_details,
    compute_next_due_after_skip,
    resolve_rule_grid_anchor_utc,
)
from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    OccurrenceStatus,
    OccurrenceTriggerReason,
    OutboxStatus,
    ScheduleStatus,
    SkippedCycleReason,
)
from app.modules.preventive_maintenance.exceptions import OccurrenceNotFoundError
from app.modules.preventive_maintenance.models.assignment import AssignmentBatch, PmSchedule
from app.modules.preventive_maintenance.models.occurrence import (
    OccurrenceCheckpointRule,
    PmOutboxEvent,
    ScheduleOccurrence,
    ScheduleSkippedCycle,
)
from app.modules.preventive_maintenance.repositories.occurrence_repository import (
    PmOccurrenceRepository,
)
from app.modules.preventive_maintenance.schemas.events import (
    PmChecklistSourceSnapshotV2Payload,
    PmOccurrenceCheckpointSnapshotV2Payload,
    PmWorkOrderCreateRequestedV2Payload,
    WorkOrderPmCancelledV1Payload,
    WorkOrderPmClosedV1Payload,
    WorkOrderPmCreatedV1Payload,
    WorkOrderPmGenerationRejectedV1Payload,
    WorkOrderPmVerifiedV1Payload,
)
from app.modules.preventive_maintenance.services.evaluation_service import (
    PmEvaluationService,
    compute_next_evaluation_due_at,
)

logger = structlog.get_logger(__name__)

WO_CREATE_COMMAND_EVENT_TYPE = "pm.work_order.create.requested.v2"
LEGACY_WO_CREATE_COMMAND_EVENT_TYPE = "pm.work_order.create.requested.v1"
LEGACY_OCCURRENCE_CREATED_EVENT_TYPE = "pm.occurrence.created.v1"


@dataclass(frozen=True)
class DispatchSummary:
    """Counts produced by a due-occurrence dispatch pass."""

    dispatched_count: int
    superseded_legacy_events: int


@dataclass(frozen=True)
class ReconciliationSummary:
    """Counts produced by a stale GENERATION_REQUESTED reconciliation pass."""

    checked_count: int
    healed_generated_count: int
    healed_completed_count: int
    healed_cancelled_count: int
    requeued_count: int
    failed_count: int


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None or dt.utcoffset() is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _canonical_core_assignee_type(assignee_type: str) -> Literal["USER", "TEAM"]:
    if assignee_type in (AssigneeType.TECHNICIAN.value, "USER"):
        return "USER"
    return "TEAM"


def _build_wo_create_command_payload(
    occ: ScheduleOccurrence,
    *,
    schedule_code: str | None,
    batch_code: str | None,
) -> PmWorkOrderCreateRequestedV2Payload:
    """Build deterministic V2 Work Order command payload from immutable S1 occurrence snapshots."""
    sorted_rules = sorted(occ.checkpoint_rules, key=lambda r: (r.display_order, str(r.id)))

    # Index S1 checklist_sources_snapshot by version_id for deterministic ordering
    s1_order_by_ver: dict[UUID, tuple[int, dict[str, Any]]] = {}
    for idx, raw_src in enumerate(occ.checklist_sources_snapshot or [], start=1):
        ver_raw = raw_src.get("checklist_template_version_id")
        if ver_raw is None:
            continue
        ver_uuid = ver_raw if isinstance(ver_raw, UUID) else UUID(str(ver_raw))
        raw_order = raw_src.get("display_order", idx)
        order_num = int(raw_order) if isinstance(raw_order, (int, str)) else idx
        s1_order_by_ver[ver_uuid] = (order_num, raw_src)

    # Collect ONLY sources represented by actual due checkpoint memberships
    sources_map: dict[UUID, tuple[int, dict[str, Any]]] = {}
    for fallback_idx, r in enumerate(sorted_rules, start=1000):
        if r.checklist_template_version_id in sources_map:
            continue
        if r.checklist_template_version_id in s1_order_by_ver:
            order_val, src_dict = s1_order_by_ver[r.checklist_template_version_id]
            ver_num_raw = src_dict.get(
                "checklist_version_number_snapshot",
                r.checklist_version_number_snapshot,
            )
            ver_num = (
                int(ver_num_raw)
                if isinstance(ver_num_raw, (int, str))
                else r.checklist_version_number_snapshot
            )
            sources_map[r.checklist_template_version_id] = (
                order_val,
                {
                    "checklist_template_id": r.checklist_template_id,
                    "checklist_template_version_id": r.checklist_template_version_id,
                    "checklist_template_code": str(
                        src_dict.get("checklist_template_code_snapshot")
                        or r.checklist_template_code_snapshot
                    ),
                    "checklist_template_name": str(
                        src_dict.get("checklist_template_name_snapshot")
                        or r.checklist_template_name_snapshot
                    ),
                    "checklist_version_number": ver_num,
                },
            )
        else:
            sources_map[r.checklist_template_version_id] = (
                fallback_idx,
                {
                    "checklist_template_id": r.checklist_template_id,
                    "checklist_template_version_id": r.checklist_template_version_id,
                    "checklist_template_code": r.checklist_template_code_snapshot,
                    "checklist_template_name": r.checklist_template_name_snapshot,
                    "checklist_version_number": r.checklist_version_number_snapshot,
                },
            )

    ordered_source_entries = sorted(
        sources_map.values(),
        key=lambda item: (item[0], str(item[1]["checklist_template_version_id"])),
    )
    checklist_sources: list[PmChecklistSourceSnapshotV2Payload] = []
    canonical_src_by_ver: dict[UUID, PmChecklistSourceSnapshotV2Payload] = {}
    for seq, (_, src_data) in enumerate(ordered_source_entries, start=1):
        src_payload = PmChecklistSourceSnapshotV2Payload(
            checklist_template_id=src_data["checklist_template_id"],
            checklist_template_version_id=src_data["checklist_template_version_id"],
            checklist_template_code=str(src_data["checklist_template_code"]),
            checklist_template_name=str(src_data["checklist_template_name"]),
            checklist_version_number=int(src_data["checklist_version_number"]),
            display_order=seq,
        )
        checklist_sources.append(src_payload)
        canonical_src_by_ver[src_payload.checklist_template_version_id] = src_payload

    primary = checklist_sources[0]
    checkpoints: list[PmOccurrenceCheckpointSnapshotV2Payload] = []
    for r in sorted_rules:
        src_p = canonical_src_by_ver[r.checklist_template_version_id]
        checkpoints.append(
            PmOccurrenceCheckpointSnapshotV2Payload(
                occurrence_checkpoint_rule_id=r.id,
                schedule_checkpoint_rule_id=r.schedule_checkpoint_rule_id,
                checklist_template_id=src_p.checklist_template_id,
                checklist_template_version_id=src_p.checklist_template_version_id,
                checklist_template_code=src_p.checklist_template_code,
                checklist_template_name=src_p.checklist_template_name,
                checklist_version_number=src_p.checklist_version_number,
                template_group_id=r.template_group_id,
                template_checkpoint_id=r.template_checkpoint_id,
                checkpoint_code=r.checkpoint_code_snapshot,
                group_name=r.group_name_snapshot,
                prompt=r.prompt_snapshot,
                response_type=r.response_type_snapshot,
                is_required=r.is_required_snapshot,
                instructions=r.instructions_snapshot,
                unit=r.unit_snapshot,
                expected_value=r.expected_value_snapshot,
                display_order=r.display_order,
                frequency_type=r.frequency_type,
                interval_value=r.interval_value,
                interval_unit=r.interval_unit,
                photo_evidence_policy=r.photo_evidence_policy,
                video_evidence_policy=r.video_evidence_policy,
                document_evidence_policy=r.document_evidence_policy,
                rule_due_at=r.rule_due_at,
            )
        )

    return PmWorkOrderCreateRequestedV2Payload(
        organization_id=occ.organization_id,
        pm_occurrence_id=occ.id,
        pm_occurrence_code=occ.occurrence_code,
        pm_schedule_id=occ.pm_schedule_id,
        pm_schedule_code=schedule_code,
        pm_assignment_batch_id=occ.assignment_batch_id,
        pm_assignment_batch_code=batch_code,
        idempotency_key=occ.idempotency_key,
        work_type="PM",
        source_type="PM_OCCURRENCE",
        priority="MEDIUM",
        asset_id=occ.asset_id,
        asset_code_snapshot=occ.asset_code_snapshot,
        asset_name_snapshot=occ.asset_name_snapshot,
        location_id_snapshot=occ.location_id_snapshot,
        assignee_type=_canonical_core_assignee_type(occ.assignee_type),
        assignee_user_id=occ.assignee_user_id,
        assignee_team_id=occ.assignee_team_id,
        assignee_name_snapshot=occ.assignee_name_snapshot,
        checklist_template_id=primary.checklist_template_id,
        checklist_template_version_id=primary.checklist_template_version_id,
        checklist_template_code_snapshot=primary.checklist_template_code,
        checklist_template_name_snapshot=primary.checklist_template_name,
        checklist_version_number_snapshot=primary.checklist_version_number,
        is_multi_checklist=len(checklist_sources) > 1,
        checklist_sources=checklist_sources,
        due_at=occ.due_at,
        scheduled_start_at=occ.due_at,
        timezone_snapshot=occ.timezone_snapshot,
        trigger_reason=occ.trigger_reason,
        checkpoint_rules=checkpoints,
        schedule_config_snapshot=occ.schedule_config_snapshot or {},
    )


class PmReconciliationService:
    """Coordinates PM-to-Core Work Order command dispatch, lifecycle intake & recovery."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = PmOccurrenceRepository(session)

    async def _stage_wo_create_command_locked(
        self,
        occ: ScheduleOccurrence,
        *,
        schedule: PmSchedule,
        now_utc: datetime,
        causation_id: str | None = None,
    ) -> tuple[PmOutboxEvent, int]:
        """Stage ``pm.work_order.create.requested.v1`` and supersede pending legacy events.

        Caller MUST already hold ``SELECT ... FOR UPDATE`` on parent ``PmSchedule``.
        """
        batch_code = (
            await self.session.execute(
                select(AssignmentBatch.batch_code).where(
                    AssignmentBatch.id == occ.assignment_batch_id
                )
            )
        ).scalar_one_or_none()

        command_payload = _build_wo_create_command_payload(
            occ,
            schedule_code=schedule.schedule_code,
            batch_code=batch_code,
        )
        attempt_key = f"wo_create:{occ.id}:attempt:{occ.generation_attempt_count}"
        cmd_event = PmOutboxEvent(
            id=uuid4(),
            event_type=WO_CREATE_COMMAND_EVENT_TYPE,
            event_version=2,
            aggregate_type="pm_occurrence",
            aggregate_id=str(occ.id),
            organization_id=occ.organization_id,
            idempotency_key=attempt_key,
            payload=command_payload.model_dump(mode="json"),
            metadata_={
                "producer": "pm-scheduler",
                "event_version": 2,
                "generation_attempt": occ.generation_attempt_count,
                "occurrence_idempotency_key": occ.idempotency_key,
            },
            correlation_id=occ.correlation_id,
            causation_id=causation_id or str(occ.pm_schedule_id),
            status=OutboxStatus.PENDING.value,
            available_at=now_utc,
        )
        self.session.add(cmd_event)
        await self.session.flush()

        # Supersede any unrouted PENDING legacy Phase 3 pm.occurrence.created.v1 row (OD-4.3)
        supersede_stmt = (
            update(PmOutboxEvent)
            .where(
                PmOutboxEvent.aggregate_type == "pm_occurrence",
                PmOutboxEvent.aggregate_id == str(occ.id),
                PmOutboxEvent.event_type == LEGACY_OCCURRENCE_CREATED_EVENT_TYPE,
                PmOutboxEvent.status == OutboxStatus.PENDING.value,
            )
            .values(
                status=OutboxStatus.SUPERSEDED.value,
                superseded_by_event_id=cmd_event.id,
                superseded_reason=(
                    "Superseded by authoritative Phase 4 command "
                    "pm.work_order.create.requested.v1 (OD-4.3)"
                ),
            )
        )
        res = await self.session.execute(supersede_stmt)
        superseded_count = int(getattr(res, "rowcount", 0))
        return cmd_event, superseded_count

    # ── 1. Dispatch DUE Occurrences (Including Legacy Phase 3 Occurrences) ───

    async def dispatch_due_occurrences(
        self,
        *,
        batch_size: int = 50,
        now: datetime | None = None,
    ) -> DispatchSummary:
        """Transition DUE occurrences into GENERATION_REQUESTED and stage Core commands.

        Uses strict schedule-first lock ordering (``FOR UPDATE SKIP LOCKED`` on
        ``PmSchedule``) inside per-occurrence savepoints so evaluator and dispatcher
        never deadlock.
        """
        now_utc = _normalize_utc(now) if now is not None else datetime.now(timezone.utc)
        candidate_rows = (
            await self.session.execute(
                select(ScheduleOccurrence.id, ScheduleOccurrence.pm_schedule_id)
                .where(ScheduleOccurrence.status == OccurrenceStatus.DUE.value)
                .order_by(ScheduleOccurrence.due_at.asc(), ScheduleOccurrence.created_at.asc())
                .limit(batch_size)
            )
        ).all()

        dispatched = 0
        superseded_total = 0

        for occ_id, schedule_id in candidate_rows:
            async with self.session.begin_nested():
                schedule = (
                    await self.session.execute(
                        select(PmSchedule)
                        .where(PmSchedule.id == schedule_id)
                        .with_for_update(skip_locked=True)
                    )
                ).scalar_one_or_none()
                if schedule is None:
                    continue

                occ = (
                    await self.session.execute(
                        select(ScheduleOccurrence)
                        .options(selectinload(ScheduleOccurrence.checkpoint_rules))
                        .where(ScheduleOccurrence.id == occ_id)
                    )
                ).scalar_one_or_none()
                if occ is None or occ.status != OccurrenceStatus.DUE.value:
                    continue
                if not occ.checkpoint_rules:
                    continue

                occ.status = OccurrenceStatus.GENERATION_REQUESTED.value
                occ.is_open = True
                occ.generation_attempt_count += 1
                occ.generation_requested_at = now_utc
                occ.last_generation_error = None
                occ.updated_at = now_utc

                _cmd, superseded = await self._stage_wo_create_command_locked(
                    occ,
                    schedule=schedule,
                    now_utc=now_utc,
                )
                dispatched += 1
                superseded_total += superseded

        await self.session.commit()
        return DispatchSummary(
            dispatched_count=dispatched,
            superseded_legacy_events=superseded_total,
        )

    # ── 2. Inbound Core Work Order Lifecycle Event Handlers ──────────────────

    async def _lock_schedule_and_occurrence(
        self,
        *,
        organization_id: UUID,
        pm_occurrence_id: UUID,
    ) -> tuple[PmSchedule, ScheduleOccurrence] | None:
        occ_lookup = await self.repo.get_occurrence_by_id_internal(pm_occurrence_id)
        if occ_lookup is None or occ_lookup.organization_id != organization_id:
            return None
        schedule = await self.repo.get_schedule_for_update(occ_lookup.pm_schedule_id)
        if schedule is None:
            return None
        occ = await self.repo.get_occurrence_by_id_internal(pm_occurrence_id)
        if occ is None or occ.organization_id != organization_id:
            return None
        return schedule, occ

    async def apply_work_order_created(
        self,
        payload: WorkOrderPmCreatedV1Payload,
        *,
        commit: bool = False,
    ) -> ScheduleOccurrence | None:
        """Apply ``work_order.pm_created.v1`` -> transition occurrence to ``GENERATED``."""
        pair = await self._lock_schedule_and_occurrence(
            organization_id=payload.organization_id,
            pm_occurrence_id=payload.pm_occurrence_id,
        )
        if pair is None:
            logger.warning(
                "Ignoring work_order.pm_created.v1 for unknown occurrence",
                pm_occurrence_id=str(payload.pm_occurrence_id),
            )
            return None
        _schedule, occ = pair

        if occ.work_order_id is not None and occ.work_order_id != payload.work_order_id:
            raise ConflictError(
                f"Occurrence '{occ.id}' is already linked to different Work Order "
                f"'{occ.work_order_id}' (received '{payload.work_order_id}')."
            )

        if occ.status in (
            OccurrenceStatus.COMPLETED.value,
            OccurrenceStatus.CANCELLED.value,
            OccurrenceStatus.SKIPPED.value,
        ):
            if occ.work_order_id is None:
                occ.work_order_id = payload.work_order_id
                occ.updated_at = datetime.now(timezone.utc)
            if commit:
                await self.session.commit()
            return occ

        occ.work_order_id = payload.work_order_id
        occ.status = OccurrenceStatus.GENERATED.value
        occ.is_open = True
        occ.last_generation_error = None
        occ.updated_at = datetime.now(timezone.utc)
        await self.session.flush()
        if commit:
            await self.session.commit()
        return occ

    async def apply_work_order_generation_rejected(
        self,
        payload: WorkOrderPmGenerationRejectedV1Payload,
        *,
        commit: bool = False,
    ) -> ScheduleOccurrence | None:
        """Apply ``work_order.pm_generation_rejected.v1`` -> ``GENERATION_FAILED`` (OD-4.4).

        Keeps occurrence open, keeps checkpoint memberships open, preserves original
        ``idempotency_key`` so authorized retry can reuse the same occurrence identity.
        """
        pair = await self._lock_schedule_and_occurrence(
            organization_id=payload.organization_id,
            pm_occurrence_id=payload.pm_occurrence_id,
        )
        if pair is None:
            return None
        _schedule, occ = pair

        if occ.work_order_id is not None or occ.status in (
            OccurrenceStatus.GENERATED.value,
            OccurrenceStatus.COMPLETED.value,
            OccurrenceStatus.CANCELLED.value,
            OccurrenceStatus.SKIPPED.value,
        ):
            return occ

        now = datetime.now(timezone.utc)
        error_msg = f"{payload.error_code}: {payload.reason}"[:1000]
        occ.last_generation_error = error_msg
        occ.updated_at = now
        if payload.error_code == "ASSET_ARCHIVED":
            occ.status = OccurrenceStatus.CANCELLED.value
            occ.is_open = False
            occ.cancelled_at = now
            occ.cancellation_reason = error_msg
            for occ_rule in occ.checkpoint_rules:
                occ_rule.is_open = False
            if _schedule.status == ScheduleStatus.ACTIVE.value:
                _schedule.status = ScheduleStatus.PAUSED.value
                _schedule.paused_at = now
                _schedule.updated_at = now
        else:
            occ.status = OccurrenceStatus.GENERATION_FAILED.value
            occ.is_open = True
        await self.session.flush()
        if commit:
            await self.session.commit()
        return occ

    async def apply_work_order_verified(
        self,
        payload: WorkOrderPmVerifiedV1Payload,
        *,
        commit: bool = False,
    ) -> ScheduleOccurrence | None:
        """Apply ``work_order.pm_verified.v1`` (qualifying when ``requires_verification=True``)."""
        if not payload.requires_verification:
            raise ConflictError("work_order.pm_verified.v1 requires requires_verification=True.")

        pair = await self._lock_schedule_and_occurrence(
            organization_id=payload.organization_id,
            pm_occurrence_id=payload.pm_occurrence_id,
        )
        if pair is None:
            return None
        _schedule, occ = pair

        if occ.work_order_id is not None and occ.work_order_id != payload.work_order_id:
            raise ConflictError(
                f"Mismatched work_order_id '{payload.work_order_id}' for occurrence '{occ.id}' "
                f"(linked to '{occ.work_order_id}')."
            )
        if occ.work_order_id is None:
            occ.work_order_id = payload.work_order_id

        if occ.status == OccurrenceStatus.COMPLETED.value and not occ.is_open:
            if commit:
                await self.session.commit()
            return occ

        eval_service = PmEvaluationService(self.session)
        updated = await eval_service.advance_rules_for_occurrence_completion(
            occurrence_id=occ.id,
            qualifying_completion_at_utc=payload.verified_at,
            commit=commit,
        )
        return updated

    async def apply_work_order_closed(
        self,
        payload: WorkOrderPmClosedV1Payload,
        *,
        commit: bool = False,
    ) -> ScheduleOccurrence | None:
        """Apply ``work_order.pm_closed.v1`` (qualifying when ``requires_verification=False``)."""
        if payload.requires_verification:
            raise ConflictError(
                "work_order.pm_closed.v1 must not advance recurrence when "
                "requires_verification=True."
            )

        pair = await self._lock_schedule_and_occurrence(
            organization_id=payload.organization_id,
            pm_occurrence_id=payload.pm_occurrence_id,
        )
        if pair is None:
            return None
        _schedule, occ = pair

        if occ.work_order_id is not None and occ.work_order_id != payload.work_order_id:
            raise ConflictError(
                f"Mismatched work_order_id '{payload.work_order_id}' for occurrence '{occ.id}' "
                f"(linked to '{occ.work_order_id}')."
            )
        if occ.work_order_id is None:
            occ.work_order_id = payload.work_order_id

        if occ.status == OccurrenceStatus.COMPLETED.value and not occ.is_open:
            if commit:
                await self.session.commit()
            return occ

        eval_service = PmEvaluationService(self.session)
        updated = await eval_service.advance_rules_for_occurrence_completion(
            occurrence_id=occ.id,
            qualifying_completion_at_utc=payload.closed_at,
            commit=commit,
        )
        return updated

    async def apply_work_order_cancelled(
        self,
        payload: WorkOrderPmCancelledV1Payload,
        *,
        commit: bool = False,
    ) -> ScheduleOccurrence | None:
        """Apply ``work_order.pm_cancelled.v1`` under OD-4.4 Option C Hybrid.

        - Marks occurrence ``CANCELLED`` and ``is_open = FALSE``.
        - Preserves occurrence and checkpoint history.
        - Explicitly KEEPS ``OccurrenceCheckpointRule.is_open = TRUE`` as held obligation so
          the evaluator cannot spawn duplicates and recurrence does NOT advance automatically.
        """
        pair = await self._lock_schedule_and_occurrence(
            organization_id=payload.organization_id,
            pm_occurrence_id=payload.pm_occurrence_id,
        )
        if pair is None:
            return None
        _schedule, occ = pair

        if occ.work_order_id is not None and occ.work_order_id != payload.work_order_id:
            raise ConflictError(
                f"Mismatched work_order_id '{payload.work_order_id}' for occurrence '{occ.id}' "
                f"(linked to '{occ.work_order_id}')."
            )
        if occ.work_order_id is None:
            occ.work_order_id = payload.work_order_id

        if occ.status == OccurrenceStatus.CANCELLED.value and not occ.is_open:
            if commit:
                await self.session.commit()
            return occ
        if occ.status == OccurrenceStatus.COMPLETED.value:
            return occ

        occ.status = OccurrenceStatus.CANCELLED.value
        occ.is_open = False
        occ.cancelled_at = _normalize_utc(payload.cancelled_at)
        occ.cancellation_reason = payload.cancellation_reason
        occ.updated_at = datetime.now(timezone.utc)
        # Intentionally leave occ.checkpoint_rules[*].is_open = True (OD-4.4 held obligation)
        await self.session.flush()
        if commit:
            await self.session.commit()
        return occ

    # ── 3. Authorized Manual Retry & Reissue Operations (OD-4.4) ─────────────

    async def retry_occurrence_generation(
        self,
        *,
        organization_id: UUID,
        occurrence_id: UUID,
        reason: str | None = None,
        now: datetime | None = None,
    ) -> ScheduleOccurrence:
        """Retry Work Order generation preserving occurrence ID & original idempotency key."""
        now_utc = _normalize_utc(now) if now is not None else datetime.now(timezone.utc)
        pair = await self._lock_schedule_and_occurrence(
            organization_id=organization_id,
            pm_occurrence_id=occurrence_id,
        )
        if pair is None:
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        schedule, occ = pair

        if occ.status not in (
            OccurrenceStatus.GENERATION_FAILED.value,
            OccurrenceStatus.GENERATION_REQUESTED.value,
            OccurrenceStatus.DUE.value,
        ):
            raise ConflictError(
                f"Cannot retry Work Order generation for occurrence in status '{occ.status}'."
            )
        if occ.work_order_id is not None:
            raise ConflictError(
                f"Occurrence '{occ.occurrence_code}' is already linked to Work Order "
                f"'{occ.work_order_id}'."
            )

        occ.status = OccurrenceStatus.GENERATION_REQUESTED.value
        occ.is_open = True
        occ.generation_attempt_count += 1
        occ.generation_requested_at = now_utc
        occ.last_generation_error = None
        occ.updated_at = now_utc

        cmd_event, _ = await self._stage_wo_create_command_locked(
            occ,
            schedule=schedule,
            now_utc=now_utc,
            causation_id=f"manual_retry:{occ.id}",
        )
        if reason:
            cmd_event.metadata_ = {**(cmd_event.metadata_ or {}), "retry_reason": reason.strip()}

        await self.session.commit()
        refreshed = await self.repo.get_occurrence_by_id_internal(occ.id)
        assert refreshed is not None
        return refreshed

    async def reissue_cancelled_occurrence(
        self,
        *,
        organization_id: UUID,
        occurrence_id: UUID,
        reason: str | None = None,
        now: datetime | None = None,
    ) -> ScheduleOccurrence:
        """Atomically reissue a replacement occurrence from a CANCELLED held occurrence (OD-4.4).

        - Preserves the cancelled occurrence and its historical audit trail.
        - Closes old ``OccurrenceCheckpointRule.is_open = FALSE``.
        - Creates a replacement ``ScheduleOccurrence`` linked via
          ``reissued_from_occurrence_id`` with a NEW occurrence ID & NEW ``idempotency_key``.
        - Copies immutable checkpoint snapshots with ``is_open = TRUE``.
        - Does NOT advance or modify ``ScheduleCheckpointRule.last_completed_at``.
        - Stages ``pm.work_order.create.requested.v1`` in ``pm.outbox_events``.
        """
        now_utc = _normalize_utc(now) if now is not None else datetime.now(timezone.utc)
        pair = await self._lock_schedule_and_occurrence(
            organization_id=organization_id,
            pm_occurrence_id=occurrence_id,
        )
        if pair is None:
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        schedule, cancelled_occ = pair

        if cancelled_occ.status != OccurrenceStatus.CANCELLED.value:
            raise ConflictError(
                f"Only CANCELLED occurrences can be reissued (current status: "
                f"'{cancelled_occ.status}')."
            )

        existing_replacement = (
            await self.session.execute(
                select(ScheduleOccurrence.id).where(
                    ScheduleOccurrence.reissued_from_occurrence_id == cancelled_occ.id
                )
            )
        ).scalar_one_or_none()
        if existing_replacement is not None:
            raise ConflictError(
                f"Cancelled occurrence '{cancelled_occ.occurrence_code}' has already been "
                f"reissued as occurrence '{existing_replacement}'."
            )

        held_rules = [r for r in cancelled_occ.checkpoint_rules if r.is_open]
        if not held_rules:
            raise ConflictError(
                f"Cancelled occurrence '{cancelled_occ.occurrence_code}' has no open held "
                "checkpoint obligations remaining to reissue."
            )

        # 1. Release old open checkpoint memberships atomically before creating new open rows
        for old_rule in held_rules:
            old_rule.is_open = False
        await self.session.flush()

        # 2. Create replacement occurrence with distinct identity & new idempotency_key
        new_id = uuid4()
        new_code = await generate_occurrence_code(self.session)
        new_occ_key = f"reissue:{cancelled_occ.id}:{new_id.hex[:12]}"
        new_idempotency_key = (
            f"pm:{cancelled_occ.pm_schedule_id}:reissue:{cancelled_occ.id}:{new_id.hex[:12]}"
        )
        corr_id = str(uuid4())

        replacement = ScheduleOccurrence(
            id=new_id,
            occurrence_code=new_code,
            organization_id=cancelled_occ.organization_id,
            assignment_batch_id=cancelled_occ.assignment_batch_id,
            pm_schedule_id=cancelled_occ.pm_schedule_id,
            asset_id=cancelled_occ.asset_id,
            asset_code_snapshot=cancelled_occ.asset_code_snapshot,
            asset_name_snapshot=cancelled_occ.asset_name_snapshot,
            location_id_snapshot=cancelled_occ.location_id_snapshot,
            checklist_template_id=cancelled_occ.checklist_template_id,
            checklist_template_version_id=cancelled_occ.checklist_template_version_id,
            checklist_template_code_snapshot=cancelled_occ.checklist_template_code_snapshot,
            checklist_template_name_snapshot=cancelled_occ.checklist_template_name_snapshot,
            checklist_version_number_snapshot=cancelled_occ.checklist_version_number_snapshot,
            is_multi_checklist=cancelled_occ.is_multi_checklist,
            checklist_sources_snapshot=list(cancelled_occ.checklist_sources_snapshot or []),
            assignee_type=cancelled_occ.assignee_type,
            assignee_user_id=cancelled_occ.assignee_user_id,
            assignee_team_id=cancelled_occ.assignee_team_id,
            assignee_name_snapshot=cancelled_occ.assignee_name_snapshot,
            occurrence_key=new_occ_key,
            idempotency_key=new_idempotency_key,
            due_at=cancelled_occ.due_at,
            evaluated_at=now_utc,
            timezone_snapshot=cancelled_occ.timezone_snapshot,
            trigger_reason=OccurrenceTriggerReason.REISSUED.value,
            status=OccurrenceStatus.GENERATION_REQUESTED.value,
            is_open=True,
            schedule_config_snapshot={
                **(cancelled_occ.schedule_config_snapshot or {}),
                "reissued_from_occurrence_id": str(cancelled_occ.id),
                "reissued_from_occurrence_code": cancelled_occ.occurrence_code,
                **({"reissue_reason": reason.strip()} if reason and reason.strip() else {}),
            },
            generation_attempt_count=1,
            generation_requested_at=now_utc,
            correlation_id=corr_id,
            reissued_from_occurrence_id=cancelled_occ.id,
            created_at=now_utc,
            updated_at=now_utc,
        )
        self.session.add(replacement)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ConflictError(
                f"Cancelled occurrence '{cancelled_occ.occurrence_code}' was concurrently reissued."
            ) from exc

        sorted_old = sorted(held_rules, key=lambda r: (r.display_order, str(r.id)))
        new_memberships: list[OccurrenceCheckpointRule] = []
        for old in sorted_old:
            new_rule = OccurrenceCheckpointRule(
                organization_id=old.organization_id,
                occurrence_id=replacement.id,
                pm_schedule_id=old.pm_schedule_id,
                schedule_checkpoint_rule_id=old.schedule_checkpoint_rule_id,
                checklist_template_id=old.checklist_template_id,
                checklist_template_version_id=old.checklist_template_version_id,
                checklist_template_code_snapshot=old.checklist_template_code_snapshot,
                checklist_template_name_snapshot=old.checklist_template_name_snapshot,
                checklist_version_number_snapshot=old.checklist_version_number_snapshot,
                template_group_id=old.template_group_id,
                template_checkpoint_id=old.template_checkpoint_id,
                checkpoint_code_snapshot=old.checkpoint_code_snapshot,
                group_name_snapshot=old.group_name_snapshot,
                prompt_snapshot=old.prompt_snapshot,
                response_type_snapshot=old.response_type_snapshot,
                is_required_snapshot=old.is_required_snapshot,
                instructions_snapshot=old.instructions_snapshot,
                unit_snapshot=old.unit_snapshot,
                expected_value_snapshot=old.expected_value_snapshot,
                display_order=old.display_order,
                frequency_type=old.frequency_type,
                interval_value=old.interval_value,
                interval_unit=old.interval_unit,
                photo_evidence_policy=old.photo_evidence_policy,
                video_evidence_policy=old.video_evidence_policy,
                document_evidence_policy=old.document_evidence_policy,
                rule_due_at=old.rule_due_at,
                is_open=True,
            )
            self.session.add(new_rule)
            new_memberships.append(new_rule)

        await self.session.flush()
        replacement_loaded = await self.repo.get_occurrence_by_id_internal(replacement.id)
        assert replacement_loaded is not None

        cmd_event, _ = await self._stage_wo_create_command_locked(
            replacement_loaded,
            schedule=schedule,
            now_utc=now_utc,
            causation_id=f"reissue:{cancelled_occ.id}",
        )
        if reason and reason.strip():
            cmd_event.metadata_ = {**(cmd_event.metadata_ or {}), "reissue_reason": reason.strip()}

        await self.session.commit()
        refreshed = await self.repo.get_occurrence_by_id_internal(replacement.id)
        assert refreshed is not None
        return refreshed

    async def skip_occurrence(
        self,
        *,
        organization_id: UUID,
        occurrence_id: UUID,
        actor_user_id: UUID | None = None,
        reason: str | None = None,
        now: datetime | None = None,
    ) -> ScheduleOccurrence:
        """Atomically skip an eligible PM occurrence under approved Option A (OD-4.5A).

        Eligible states: ``DUE`` (no linked WO), ``GENERATION_FAILED`` (no linked WO),
        and ``CANCELLED`` (holding open memberships, not superseded by a reissue).

        Option A recurrence semantics:
        - Preserves the existing scheduled recurrence grid (never ``skipped_at + interval``).
        - Advances ONLY included checkpoint rules to the earliest valid grid boundary
          strictly after ``skipped_at`` (preserving already-future boundaries unchanged).
        - Leaves ``last_completed_at`` strictly unchanged.
        - Preserves prior D9 missed-cycle history without double-counting, records any
          uncounted intermediate cycles as ``OPEN_OCCURRENCE_ACTIVE``, and records the
          planner-skipped occurrence cycle once as ``PLANNER_SKIPPED``.
        - Marks occurrence ``SKIPPED``, ``is_open = FALSE``, closes included open
          memberships, supersedes pending outbox rows, and recomputes schedule
          ``next_evaluation_due_at`` atomically under schedule-first ``FOR UPDATE`` lock.
        """
        skipped_at_utc = _normalize_utc(now) if now is not None else datetime.now(timezone.utc)
        pair = await self._lock_schedule_and_occurrence(
            organization_id=organization_id,
            pm_occurrence_id=occurrence_id,
        )
        if pair is None:
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        schedule, occ = pair

        eligible_statuses = {
            OccurrenceStatus.DUE.value,
            OccurrenceStatus.GENERATION_FAILED.value,
            OccurrenceStatus.CANCELLED.value,
        }
        if occ.status not in eligible_statuses:
            raise ConflictError(
                f"Cannot skip PM occurrence '{occ.occurrence_code}' in status '{occ.status}'."
            )
        if (
            occ.status in (OccurrenceStatus.DUE.value, OccurrenceStatus.GENERATION_FAILED.value)
            and occ.work_order_id is not None
        ):
            raise ConflictError(
                f"Cannot skip PM occurrence '{occ.occurrence_code}' because it is linked to "
                f"active Work Order '{occ.work_order_id}'."
            )

        # Reject if this occurrence was already superseded by a replacement occurrence
        replacement_id = (
            await self.session.execute(
                select(ScheduleOccurrence.id).where(
                    ScheduleOccurrence.reissued_from_occurrence_id == occ.id
                )
            )
        ).scalar_one_or_none()
        if replacement_id is not None:
            raise ConflictError(
                f"Cannot skip superseded PM occurrence '{occ.occurrence_code}' "
                f"(already reissued as '{replacement_id}')."
            )

        open_memberships = [r for r in occ.checkpoint_rules if r.is_open]
        if not open_memberships:
            raise ConflictError(
                f"PM occurrence '{occ.occurrence_code}' has no eligible open checkpoint "
                "memberships to skip."
            )

        previous_status = occ.status
        rules_by_id = {r.id: r for r in schedule.checkpoint_rules}
        cleaned_reason = reason.strip() if reason and reason.strip() else None

        for occ_rule in open_memberships:
            occ_rule.is_open = False
            sched_rule = rules_by_id.get(occ_rule.schedule_checkpoint_rule_id)
            if sched_rule is None:
                continue

            # 1. Option A grid-preserving next_due_at (never last_completed_at mutation)
            grid_anchor = resolve_rule_grid_anchor_utc(
                effective_start_date=schedule.effective_start_date,
                first_due_mode=schedule.first_due_mode,
                first_due_at_utc=sched_rule.first_due_at,
                last_completed_at_utc=sched_rule.last_completed_at,
                rule_due_at_utc=occ_rule.rule_due_at,
                tz_name=schedule.timezone,
            )
            rule_due_utc = _normalize_utc(occ_rule.rule_due_at)
            new_next_due = compute_next_due_after_skip(
                rule_due_at_utc=rule_due_utc,
                skipped_at_utc=skipped_at_utc,
                interval_value=sched_rule.interval_value,
                interval_unit=sched_rule.interval_unit,
                tz_name=schedule.timezone,
                grid_anchor_utc=grid_anchor,
                frequency_type=sched_rule.frequency_type,
            )

            # 2. D9 accounting: preserve existing rows and avoid double-counting any cycle
            #    already accounted for up to ``sched_rule.last_missed_at``
            already_counted_up_to = (
                max(rule_due_utc, _normalize_utc(sched_rule.last_missed_at))
                if sched_rule.last_missed_at is not None
                else rule_due_utc
            )
            additional_missed, first_extra_missed, _ = compute_missed_cycle_details(
                due_at_utc=already_counted_up_to,
                reference_utc=skipped_at_utc,
                interval_value=sched_rule.interval_value,
                interval_unit=sched_rule.interval_unit,
                tz_name=schedule.timezone,
                frequency_type=sched_rule.frequency_type,
            )
            if additional_missed >= 1 and first_extra_missed is not None:
                self.session.add(
                    ScheduleSkippedCycle(
                        organization_id=schedule.organization_id,
                        pm_schedule_id=schedule.id,
                        schedule_checkpoint_rule_id=sched_rule.id,
                        missed_due_at=first_extra_missed,
                        detected_at=skipped_at_utc,
                        skipped_cycle_count=additional_missed,
                        reason=SkippedCycleReason.OPEN_OCCURRENCE_ACTIVE.value,
                        catchup_occurrence_id=occ.id,
                    )
                )
                sched_rule.missed_cycles_count += additional_missed
                schedule.missed_cycles_total += additional_missed

            # Record the planner-skipped occurrence cycle exactly once
            self.session.add(
                ScheduleSkippedCycle(
                    organization_id=schedule.organization_id,
                    pm_schedule_id=schedule.id,
                    schedule_checkpoint_rule_id=sched_rule.id,
                    missed_due_at=rule_due_utc,
                    detected_at=skipped_at_utc,
                    skipped_cycle_count=1,
                    reason=SkippedCycleReason.PLANNER_SKIPPED.value,
                    catchup_occurrence_id=occ.id,
                )
            )
            sched_rule.missed_cycles_count += 1
            schedule.missed_cycles_total += 1
            sched_rule.last_missed_at = None
            sched_rule.next_due_at = new_next_due
            # Explicitly preserve sched_rule.last_completed_at untouched!

        occ.status = OccurrenceStatus.SKIPPED.value
        occ.is_open = False
        occ.updated_at = skipped_at_utc
        occ.schedule_config_snapshot = {
            **(occ.schedule_config_snapshot or {}),
            "skip_audit": {
                "skipped_at": skipped_at_utc.isoformat(),
                "skipped_by_user_id": str(actor_user_id) if actor_user_id else None,
                "previous_status": previous_status,
                "reason": cleaned_reason,
                "policy": "OPTION_A_PRESERVE_CADENCE",
            },
        }

        # Supersede any pending outbox rows for this occurrence so no WO can be dispatched
        await self.session.execute(
            update(PmOutboxEvent)
            .where(
                PmOutboxEvent.aggregate_type == "pm_occurrence",
                PmOutboxEvent.aggregate_id == str(occ.id),
                PmOutboxEvent.status == OutboxStatus.PENDING.value,
            )
            .values(
                status=OutboxStatus.SUPERSEDED.value,
                superseded_reason="Occurrence explicitly skipped by planner (OD-4.5A)",
            )
        )

        await self.session.flush()
        remaining_open_ids = await self.repo.get_open_rule_ids_for_schedule(schedule.id)
        schedule.next_evaluation_due_at = compute_next_evaluation_due_at(
            list(schedule.checkpoint_rules),
            remaining_open_ids,
        )
        await self.session.commit()

        logger.info(
            "PM occurrence skipped under Option A (OD-4.5A)",
            occurrence_id=str(occ.id),
            occurrence_code=occ.occurrence_code,
            pm_schedule_id=str(schedule.id),
            previous_status=previous_status,
            actor_user_id=str(actor_user_id) if actor_user_id else None,
            skipped_rule_count=len(open_memberships),
            skipped_at=skipped_at_utc.isoformat(),
        )
        refreshed = await self.repo.get_occurrence_by_id_internal(occ.id)
        assert refreshed is not None
        return refreshed


async def reconcile_stale_generation_requests(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    core_client: CoreDomainClient,
    stale_after_seconds: int = 300,
    batch_size: int = 50,
    now: datetime | None = None,
) -> ReconciliationSummary:
    """Reconcile stale ``GENERATION_REQUESTED`` occurrences without holding DB locks over HTTP.

    1. Reads stale ``(id, organization_id, pm_schedule_id)`` rows in a short read-only session.
    2. Queries Core ``POST /internal/work-orders/pm-lookup`` outside any DB transaction.
    3. Re-acquires schedule-first ``FOR UPDATE`` lock in a fresh short DB transaction to heal
       linked state or re-stage ``pm.work_order.create.requested.v1`` with the SAME
       ``idempotency_key``.
    """
    now_utc = _normalize_utc(now) if now is not None else datetime.now(timezone.utc)
    cutoff = now_utc - timedelta(seconds=stale_after_seconds)

    async with session_factory() as read_session:
        candidates = (
            await read_session.execute(
                select(
                    ScheduleOccurrence.id,
                    ScheduleOccurrence.organization_id,
                    ScheduleOccurrence.pm_schedule_id,
                )
                .where(
                    ScheduleOccurrence.status == OccurrenceStatus.GENERATION_REQUESTED.value,
                    func.coalesce(
                        ScheduleOccurrence.generation_requested_at,
                        ScheduleOccurrence.created_at,
                    )
                    <= cutoff,
                )
                .order_by(
                    func.coalesce(
                        ScheduleOccurrence.generation_requested_at,
                        ScheduleOccurrence.created_at,
                    ).asc()
                )
                .limit(batch_size)
            )
        ).all()

    healed_generated = 0
    healed_completed = 0
    healed_cancelled = 0
    requeued = 0
    failed = 0

    for occ_id, org_id, schedule_id in candidates:
        try:
            lookup = await core_client.lookup_pm_work_order(
                organization_id=org_id,
                pm_occurrence_id=occ_id,
            )
        except Exception as exc:
            failed += 1
            logger.warning(
                "Core lookup failed during stale PM reconciliation",
                pm_occurrence_id=str(occ_id),
                error=str(exc),
            )
            continue

        async with session_factory() as write_session:
            try:
                svc = PmReconciliationService(write_session)
                schedule = await svc.repo.get_schedule_for_update(schedule_id)
                if schedule is None:
                    continue
                occ = await svc.repo.get_occurrence_by_id_internal(occ_id)
                if occ is None or occ.status != OccurrenceStatus.GENERATION_REQUESTED.value:
                    continue

                occ.last_reconciled_at = now_utc

                if lookup.found and lookup.work_order_id is not None:
                    occ.work_order_id = lookup.work_order_id
                    if lookup.status == "CANCELLED" and lookup.cancelled_at is not None:
                        occ.status = OccurrenceStatus.CANCELLED.value
                        occ.is_open = False
                        occ.cancelled_at = _normalize_utc(lookup.cancelled_at)
                        occ.cancellation_reason = (
                            lookup.cancellation_reason or "Cancelled in Core (reconciled)"
                        )
                        occ.updated_at = now_utc
                        await write_session.commit()
                        healed_cancelled += 1
                    elif (
                        lookup.qualifying_milestone_reached == "VERIFIED"
                        and lookup.verified_at is not None
                    ):
                        eval_svc = PmEvaluationService(write_session)
                        await eval_svc.advance_rules_for_occurrence_completion(
                            occurrence_id=occ.id,
                            qualifying_completion_at_utc=lookup.verified_at,
                            commit=True,
                        )
                        healed_completed += 1
                    elif (
                        lookup.qualifying_milestone_reached == "CLOSED"
                        and lookup.closed_at is not None
                    ):
                        eval_svc = PmEvaluationService(write_session)
                        await eval_svc.advance_rules_for_occurrence_completion(
                            occurrence_id=occ.id,
                            qualifying_completion_at_utc=lookup.closed_at,
                            commit=True,
                        )
                        healed_completed += 1
                    else:
                        occ.status = OccurrenceStatus.GENERATED.value
                        occ.is_open = True
                        occ.last_generation_error = None
                        occ.updated_at = now_utc
                        await write_session.commit()
                        healed_generated += 1
                else:
                    # Core has no Work Order for this occurrence; safely re-stage command
                    occ.generation_attempt_count += 1
                    occ.generation_requested_at = now_utc
                    occ.updated_at = now_utc
                    await svc._stage_wo_create_command_locked(
                        occ,
                        schedule=schedule,
                        now_utc=now_utc,
                        causation_id=f"reconcile:{occ.id}",
                    )
                    await write_session.commit()
                    requeued += 1
            except Exception as exc:
                await write_session.rollback()
                failed += 1
                logger.exception(
                    "Failed writing reconciliation update for PM occurrence",
                    pm_occurrence_id=str(occ_id),
                    error=str(exc),
                )

    return ReconciliationSummary(
        checked_count=len(candidates),
        healed_generated_count=healed_generated,
        healed_completed_count=healed_completed,
        healed_cancelled_count=healed_cancelled,
        requeued_count=requeued,
        failed_count=failed,
    )
