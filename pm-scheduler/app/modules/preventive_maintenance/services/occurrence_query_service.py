"""Core-authorized query service for PM Calendar/Agenda, Occurrences & Evaluator Diagnostics.

Enforces:
- Core-authoritative JWT verification, permission evaluation (``pm.occurrences.view``),
  visibility scope (``ORG_SCOPED`` vs ``ASSIGNED_ONLY``), and location-derived
  ``accessible_asset_ids``.
- DG-7 persisted-only Calendar semantics: returns persisted ``ScheduleOccurrence`` rows
  and persisted active ``ScheduleCheckpointRule.next_due_at`` entries (never duplicating
  rules already represented by an open occurrence and never projecting speculative future
  cycles).
- Legacy null ``location_id_snapshot`` handling: lazily and idempotently resolves missing
  asset location snapshots via Core ``POST /internal/pm/resolve-asset-locations`` before
  applying location filters so legacy schedules are never silently omitted.
"""

from __future__ import annotations

import csv
import io
import math
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, ValidationError
from app.integrations.core_domain.client import CoreAuthContext, CoreDomainClient
from app.modules.preventive_maintenance.domain.recurrence import (
    add_time_based_interval,
    validate_iana_timezone,
)
from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    CalendarDueState,
    CalendarItemType,
    CheckpointResponseType,
    EvidencePolicy,
    FrequencyType,
    IntervalUnit,
    OccurrenceStatus,
    OccurrenceTriggerReason,
)
from app.modules.preventive_maintenance.exceptions import OccurrenceNotFoundError
from app.modules.preventive_maintenance.models.assignment import PmSchedule, ScheduleCheckpointRule
from app.modules.preventive_maintenance.models.occurrence import (
    OccurrenceCheckpointRule,
    ScheduleOccurrence,
)
from app.modules.preventive_maintenance.repositories.occurrence_repository import (
    PmOccurrenceRepository,
)
from app.modules.preventive_maintenance.schemas.occurrence import (
    CalendarCheckpointPreviewOut,
    OccurrenceChecklistSourceOut,
    OccurrenceCheckpointRuleOut,
    PmCalendarItemOut,
    PmCalendarResponse,
    PmEvaluatorDiagnosticsOut,
    PmTodaySummaryResponse,
    ScheduleOccurrenceDetailOut,
    ScheduleOccurrenceListResponse,
    ScheduleOccurrenceSummaryOut,
    TodayAssignedMachineSummaryOut,
)
from app.modules.preventive_maintenance.services.evaluation_service import (
    build_checklist_sources_snapshot,
)
from app.modules.preventive_maintenance.services.reconciliation_service import (
    PmReconciliationService,
)

logger = structlog.get_logger(__name__)

MAX_CALENDAR_RANGE_DAYS: int = 366


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None or dt.utcoffset() is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _shift_to_next_working_day(
    dt_utc: datetime,
    tz: ZoneInfo,
    working_days: set[int],
) -> datetime:
    """If ``dt_utc`` falls on a non-working weekday in ``tz``, shift to the next working day."""
    norm = _normalize_utc(dt_utc)
    if not working_days or len(working_days) >= 7:
        return norm
    local_dt = norm.astimezone(tz)
    if local_dt.isoweekday() in working_days:
        return norm
    for offset in range(1, 8):
        candidate_date = local_dt.date() + timedelta(days=offset)
        if candidate_date.isoweekday() in working_days:
            shifted_local = datetime.combine(candidate_date, local_dt.time(), tzinfo=tz)
            return shifted_local.astimezone(timezone.utc)
    return norm


def _derive_occurrence_due_state(
    occ: ScheduleOccurrence,
    now_utc: datetime,
    tz: ZoneInfo | None = None,
) -> tuple[CalendarDueState, bool]:
    if occ.status == OccurrenceStatus.COMPLETED.value or not occ.is_open:
        return CalendarDueState.COMPLETED, False
    due_utc = _normalize_utc(occ.due_at)
    zone = tz or validate_iana_timezone(
        str((occ.schedule_config_snapshot or {}).get("timezone") or "UTC")
    )
    if due_utc.astimezone(zone).date() < now_utc.astimezone(zone).date():
        return CalendarDueState.OVERDUE, True
    return CalendarDueState.DUE, False


def _derive_rule_due_state(
    due_at: datetime,
    now_utc: datetime,
    tz: ZoneInfo | None = None,
) -> tuple[CalendarDueState, bool]:
    due_utc = _normalize_utc(due_at)
    zone = tz or timezone.utc
    due_local = due_utc.astimezone(zone).date()
    today_local = now_utc.astimezone(zone).date()
    if due_local < today_local:
        return CalendarDueState.OVERDUE, True
    if due_local == today_local:
        return CalendarDueState.DUE, False
    return CalendarDueState.UPCOMING, False


def _is_caller_assigned(
    *,
    assignee_type: str,
    assignee_user_id: UUID | None,
    assignee_team_id: UUID | None,
    auth: CoreAuthContext,
) -> bool:
    if auth.visibility_scope == "ORG_SCOPED":
        return True
    if assignee_type == AssigneeType.TECHNICIAN.value:
        return assignee_user_id is not None and assignee_user_id == auth.user_id
    if assignee_type == AssigneeType.TEAM.value:
        return assignee_team_id is not None and assignee_team_id in set(auth.team_ids)
    return False


def _serialize_checklist_sources_snapshot(
    raw_sources: list[dict[str, object]] | None,
    *,
    fallback_template_id: UUID,
    fallback_version_id: UUID,
    fallback_code: str,
    fallback_name: str,
    fallback_version_number: int,
) -> list[OccurrenceChecklistSourceOut]:
    if raw_sources:
        parsed = [OccurrenceChecklistSourceOut.model_validate(s) for s in raw_sources]
        return sorted(parsed, key=lambda s: (s.display_order, str(s.checklist_template_version_id)))
    return [
        OccurrenceChecklistSourceOut(
            checklist_template_id=fallback_template_id,
            checklist_template_version_id=fallback_version_id,
            checklist_template_code=fallback_code,
            checklist_template_name=fallback_name,
            checklist_version_number=fallback_version_number,
            display_order=1,
        )
    ]


def _serialize_occ_checkpoint_rule(rule: OccurrenceCheckpointRule) -> OccurrenceCheckpointRuleOut:
    return OccurrenceCheckpointRuleOut(
        id=rule.id,
        occurrence_id=rule.occurrence_id,
        pm_schedule_id=rule.pm_schedule_id,
        schedule_checkpoint_rule_id=rule.schedule_checkpoint_rule_id,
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
        response_type_snapshot=CheckpointResponseType(rule.response_type_snapshot),
        is_required_snapshot=rule.is_required_snapshot,
        instructions_snapshot=rule.instructions_snapshot,
        unit_snapshot=rule.unit_snapshot,
        expected_value_snapshot=rule.expected_value_snapshot,
        display_order=rule.display_order,
        frequency_type=FrequencyType(rule.frequency_type),
        interval_value=rule.interval_value,
        interval_unit=IntervalUnit(rule.interval_unit),
        photo_evidence_policy=EvidencePolicy(rule.photo_evidence_policy),
        video_evidence_policy=EvidencePolicy(rule.video_evidence_policy),
        document_evidence_policy=EvidencePolicy(rule.document_evidence_policy),
        rule_due_at=rule.rule_due_at,
        is_open=rule.is_open,
        created_at=rule.created_at,
    )


def _serialize_occurrence_summary(
    occ: ScheduleOccurrence,
    now_utc: datetime,
) -> ScheduleOccurrenceSummaryOut:
    due_state, is_overdue = _derive_occurrence_due_state(occ, now_utc)
    return ScheduleOccurrenceSummaryOut(
        id=occ.id,
        occurrence_code=occ.occurrence_code,
        organization_id=occ.organization_id,
        assignment_batch_id=occ.assignment_batch_id,
        pm_schedule_id=occ.pm_schedule_id,
        asset_id=occ.asset_id,
        asset_code_snapshot=occ.asset_code_snapshot,
        asset_name_snapshot=occ.asset_name_snapshot,
        location_id_snapshot=occ.location_id_snapshot,
        checklist_template_id=occ.checklist_template_id,
        checklist_template_version_id=occ.checklist_template_version_id,
        checklist_template_code_snapshot=occ.checklist_template_code_snapshot,
        checklist_template_name_snapshot=occ.checklist_template_name_snapshot,
        checklist_version_number_snapshot=occ.checklist_version_number_snapshot,
        is_multi_checklist=bool(occ.is_multi_checklist),
        checklist_sources_snapshot=_serialize_checklist_sources_snapshot(
            occ.checklist_sources_snapshot,
            fallback_template_id=occ.checklist_template_id,
            fallback_version_id=occ.checklist_template_version_id,
            fallback_code=occ.checklist_template_code_snapshot,
            fallback_name=occ.checklist_template_name_snapshot,
            fallback_version_number=occ.checklist_version_number_snapshot,
        ),
        assignee_type=AssigneeType(occ.assignee_type),
        assignee_user_id=occ.assignee_user_id,
        assignee_team_id=occ.assignee_team_id,
        assignee_name_snapshot=occ.assignee_name_snapshot,
        occurrence_key=occ.occurrence_key,
        idempotency_key=occ.idempotency_key,
        due_at=occ.due_at,
        evaluated_at=occ.evaluated_at,
        timezone_snapshot=occ.timezone_snapshot,
        trigger_reason=OccurrenceTriggerReason(occ.trigger_reason),
        status=OccurrenceStatus(occ.status),
        is_open=occ.is_open,
        is_overdue=is_overdue,
        due_state=due_state,
        checkpoint_count=len(occ.checkpoint_rules),
        work_order_id=occ.work_order_id,
        generation_attempt_count=occ.generation_attempt_count,
        generation_requested_at=occ.generation_requested_at,
        last_reconciled_at=occ.last_reconciled_at,
        last_generation_error=occ.last_generation_error,
        completed_at=occ.completed_at,
        cancelled_at=occ.cancelled_at,
        cancellation_reason=occ.cancellation_reason,
        reissued_from_occurrence_id=occ.reissued_from_occurrence_id,
        created_at=occ.created_at,
        updated_at=occ.updated_at,
    )


def _serialize_occurrence_detail(
    occ: ScheduleOccurrence,
    now_utc: datetime,
) -> ScheduleOccurrenceDetailOut:
    summary = _serialize_occurrence_summary(occ, now_utc)
    sorted_rules = sorted(occ.checkpoint_rules, key=lambda r: (r.display_order, str(r.id)))
    return ScheduleOccurrenceDetailOut(
        **summary.model_dump(),
        schedule_config_snapshot=occ.schedule_config_snapshot or {},
        correlation_id=occ.correlation_id,
        checkpoint_rules=[_serialize_occ_checkpoint_rule(r) for r in sorted_rules],
    )


class PmOccurrenceQueryService:
    """Core-authorized query service for Calendar, Occurrences, and Evaluator Diagnostics."""

    def __init__(
        self,
        session: AsyncSession,
        core_client: CoreDomainClient,
    ) -> None:
        self.session = session
        self.repo = PmOccurrenceRepository(session)
        self.core_client = core_client

    async def _resolve_location_filter_and_backfill_legacy(
        self,
        *,
        user_authorization: str | None,
        organization_id: UUID,
        location_id: UUID | None,
        required_permission: str = "pm.occurrences.view",
    ) -> list[UUID] | None:
        """Resolve location subtree IDs and lazily backfill legacy null location snapshots.

        Runs ONLY when ``location_id`` filtering is requested (or when legacy schedules/occurrences
        with null ``location_id_snapshot`` exist during a location-filtered query), delegating
        strictly to Core ``POST /internal/pm/resolve-asset-locations``.
        """
        if location_id is None:
            return None

        legacy_asset_ids = await self.repo.get_legacy_null_location_asset_ids(organization_id)
        resolved = await self.core_client.resolve_asset_locations(
            user_authorization=user_authorization,
            required_permission=required_permission,
            asset_ids=legacy_asset_ids,
            filter_location_id=location_id,
        )
        if resolved.asset_locations:
            loc_map = {item.asset_id: item.location_id for item in resolved.asset_locations}
            updated = await self.repo.backfill_location_snapshots(organization_id, loc_map)
            if updated > 0:
                await self.session.commit()
                logger.info(
                    "Backfilled legacy PM location_id_snapshot rows via Core internal API",
                    organization_id=str(organization_id),
                    updated_rows=updated,
                )
        return (
            resolved.matching_location_ids
            if resolved.matching_location_ids is not None
            else [location_id]
        )

    async def list_occurrences(
        self,
        *,
        user_authorization: str | None,
        from_due_at: datetime | None = None,
        to_due_at: datetime | None = None,
        asset_id: UUID | None = None,
        location_id: UUID | None = None,
        assignment_batch_id: UUID | None = None,
        pm_schedule_id: UUID | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        status: OccurrenceStatus | None = None,
        overdue_only: bool = False,
        page: int = 1,
        page_size: int = 25,
    ) -> ScheduleOccurrenceListResponse:
        """List PM occurrences within caller org, visibility, and location scope."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.occurrences.view",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        if from_due_at is not None and to_due_at is not None:
            if _normalize_utc(to_due_at) < _normalize_utc(from_due_at):
                raise ValidationError("to_due_at must be greater than or equal to from_due_at.")

        matching_locations = await self._resolve_location_filter_and_backfill_legacy(
            user_authorization=user_authorization,
            organization_id=auth.organization_id,
            location_id=location_id,
        )

        now_utc = datetime.now(timezone.utc)
        rows, total = await self.repo.list_occurrences(
            auth.organization_id,
            now_utc=now_utc,
            from_due_at=_normalize_utc(from_due_at) if from_due_at else None,
            to_due_at=_normalize_utc(to_due_at) if to_due_at else None,
            asset_id=asset_id,
            matching_location_ids=matching_locations,
            assignment_batch_id=assignment_batch_id,
            pm_schedule_id=pm_schedule_id,
            assignee_type=assignee_type,
            assignee_user_id=assignee_user_id,
            assignee_team_id=assignee_team_id,
            status=status,
            overdue_only=overdue_only,
            visibility_scope=auth.visibility_scope,
            caller_user_id=auth.user_id,
            caller_team_ids=auth.team_ids,
            accessible_asset_ids=auth.accessible_asset_ids,
            page=page,
            page_size=page_size,
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        return ScheduleOccurrenceListResponse(
            items=[_serialize_occurrence_summary(o, now_utc) for o in rows],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_occurrence_detail(
        self,
        *,
        user_authorization: str | None,
        occurrence_id: UUID,
    ) -> ScheduleOccurrenceDetailOut:
        """Retrieve one occurrence with immutable 7-field checkpoint membership (IDOR-safe 404)."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.occurrences.view",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        occ = await self.repo.get_occurrence_by_id(auth.organization_id, occurrence_id)
        if occ is None:
            raise OccurrenceNotFoundError(f"PM occurrence '{occurrence_id}' was not found.")

        if not _is_caller_assigned(
            assignee_type=occ.assignee_type,
            assignee_user_id=occ.assignee_user_id,
            assignee_team_id=occ.assignee_team_id,
            auth=auth,
        ):
            raise OccurrenceNotFoundError(f"PM occurrence '{occurrence_id}' was not found.")

        if (
            auth.accessible_asset_ids is not None
            and occ.asset_id not in set(auth.accessible_asset_ids)
        ):
            raise OccurrenceNotFoundError(f"PM occurrence '{occurrence_id}' was not found.")

        return _serialize_occurrence_detail(occ, datetime.now(timezone.utc))

    async def get_calendar(
        self,
        *,
        user_authorization: str | None,
        from_at: datetime,
        to_at: datetime,
        asset_id: UUID | None = None,
        location_id: UUID | None = None,
        assignment_batch_id: UUID | None = None,
        pm_schedule_id: UUID | None = None,
        checklist_template_id: UUID | None = None,
        interval_unit: IntervalUnit | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        status: OccurrenceStatus | None = None,
        due_state: CalendarDueState | None = None,
        page: int = 1,
        page_size: int = 50,
    ) -> PmCalendarResponse:
        """Return persisted Calendar/Agenda items within a bounded date range (DG-7)."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.occurrences.view",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        from_utc = _normalize_utc(from_at)
        to_utc = _normalize_utc(to_at)
        if to_utc < from_utc:
            raise ValidationError("to_at must be greater than or equal to from_at.")
        if (to_utc - from_utc).total_seconds() > MAX_CALENDAR_RANGE_DAYS * 86400:
            raise ValidationError(
                f"Calendar date range cannot exceed {MAX_CALENDAR_RANGE_DAYS} days."
            )

        matching_locations = await self._resolve_location_filter_and_backfill_legacy(
            user_authorization=user_authorization,
            organization_id=auth.organization_id,
            location_id=location_id,
        )

        now_utc = datetime.now(timezone.utc)
        working_days_set = {
            d for d in (auth.working_days or [1, 2, 3, 4, 5]) if 1 <= d <= 7
        } or {1, 2, 3, 4, 5}
        calendar_items: list[PmCalendarItemOut] = []

        # 1. Persisted ScheduleOccurrence items (shifted to next working day if on an off-day)
        occurrences = await self.repo.list_calendar_occurrences_in_range(
            auth.organization_id,
            from_at=from_utc,
            to_at=to_utc,
            asset_id=asset_id,
            matching_location_ids=matching_locations,
            assignment_batch_id=assignment_batch_id,
            pm_schedule_id=pm_schedule_id,
            assignee_type=assignee_type,
            assignee_user_id=assignee_user_id,
            assignee_team_id=assignee_team_id,
            status=status,
            visibility_scope=auth.visibility_scope,
            caller_user_id=auth.user_id,
            caller_team_ids=auth.team_ids,
            accessible_asset_ids=auth.accessible_asset_ids,
        )
        archived_asset_set = set(auth.archived_asset_ids)
        covered_rule_dates: set[tuple[UUID, UUID, date]] = set()
        for occ in occurrences:
            if occ.asset_id in archived_asset_set:
                continue
            if (
                occ.status == OccurrenceStatus.GENERATION_FAILED.value
                and (occ.last_generation_error or "").startswith("ASSET_ARCHIVED:")
            ):
                continue
            occ_tz = validate_iana_timezone(
                str((occ.schedule_config_snapshot or {}).get("timezone") or "UTC")
            )
            display_occ_due = _shift_to_next_working_day(occ.due_at, occ_tz, working_days_set)
            if display_occ_due < from_utc or display_occ_due > to_utc:
                continue
            item_due_state, is_overdue = _derive_occurrence_due_state(occ, now_utc, occ_tz)
            if due_state is not None and item_due_state != due_state:
                continue
            sorted_rules = sorted(occ.checkpoint_rules, key=lambda r: (r.display_order, str(r.id)))
            if checklist_template_id is not None:
                sorted_rules = [
                    r for r in sorted_rules if r.checklist_template_id == checklist_template_id
                ]
                if not sorted_rules:
                    continue
            if interval_unit is not None:
                sorted_rules = [
                    r for r in sorted_rules if IntervalUnit(r.interval_unit) == interval_unit
                ]
                if not sorted_rules:
                    continue
            occ_display_date = display_occ_due.astimezone(occ_tz).date()
            for occ_rule in sorted_rules:
                covered_rule_dates.add(
                    (occ.pm_schedule_id, occ_rule.schedule_checkpoint_rule_id, occ_display_date)
                )
            calendar_items.append(
                PmCalendarItemOut(
                    item_type=CalendarItemType.OCCURRENCE,
                    due_at=display_occ_due,
                    due_state=item_due_state,
                    is_overdue=is_overdue,
                    organization_id=occ.organization_id,
                    assignment_batch_id=occ.assignment_batch_id,
                    pm_schedule_id=occ.pm_schedule_id,
                    schedule_code=(occ.schedule_config_snapshot or {}).get("schedule_code"),
                    asset_id=occ.asset_id,
                    asset_code_snapshot=occ.asset_code_snapshot,
                    asset_name_snapshot=occ.asset_name_snapshot,
                    location_id_snapshot=occ.location_id_snapshot,
                    checklist_template_id=occ.checklist_template_id,
                    checklist_template_version_id=occ.checklist_template_version_id,
                    checklist_template_code_snapshot=occ.checklist_template_code_snapshot,
                    checklist_template_name_snapshot=occ.checklist_template_name_snapshot,
                    checklist_version_number_snapshot=occ.checklist_version_number_snapshot,
                    is_multi_checklist=bool(occ.is_multi_checklist),
                    checklist_sources_snapshot=_serialize_checklist_sources_snapshot(
                        occ.checklist_sources_snapshot,
                        fallback_template_id=occ.checklist_template_id,
                        fallback_version_id=occ.checklist_template_version_id,
                        fallback_code=occ.checklist_template_code_snapshot,
                        fallback_name=occ.checklist_template_name_snapshot,
                        fallback_version_number=occ.checklist_version_number_snapshot,
                    ),
                    assignee_type=AssigneeType(occ.assignee_type),
                    assignee_user_id=occ.assignee_user_id,
                    assignee_team_id=occ.assignee_team_id,
                    assignee_name_snapshot=occ.assignee_name_snapshot,
                    timezone_snapshot=occ.timezone_snapshot,
                    occurrence_id=occ.id,
                    occurrence_code=occ.occurrence_code,
                    occurrence_status=OccurrenceStatus(occ.status),
                    trigger_reason=OccurrenceTriggerReason(occ.trigger_reason),
                    work_order_id=occ.work_order_id,
                    checkpoint_count=len(sorted_rules),
                    checkpoints=[
                        CalendarCheckpointPreviewOut(
                            schedule_checkpoint_rule_id=r.schedule_checkpoint_rule_id,
                            template_checkpoint_id=r.template_checkpoint_id,
                            checklist_template_id=r.checklist_template_id,
                            checklist_template_version_id=r.checklist_template_version_id,
                            checklist_template_code_snapshot=r.checklist_template_code_snapshot,
                            checklist_template_name_snapshot=r.checklist_template_name_snapshot,
                            checklist_version_number_snapshot=r.checklist_version_number_snapshot,
                            checkpoint_code_snapshot=r.checkpoint_code_snapshot,
                            group_name_snapshot=r.group_name_snapshot,
                            prompt_snapshot=r.prompt_snapshot,
                            is_required_snapshot=r.is_required_snapshot,
                            frequency_type=FrequencyType(r.frequency_type),
                            interval_value=r.interval_value,
                            interval_unit=IntervalUnit(r.interval_unit),
                            photo_evidence_policy=EvidencePolicy(r.photo_evidence_policy),
                            video_evidence_policy=EvidencePolicy(r.video_evidence_policy),
                            document_evidence_policy=EvidencePolicy(r.document_evidence_policy),
                            rule_due_at=r.rule_due_at,
                            work_order_id=occ.work_order_id,
                            occurrence_status=occ.status,
                        )
                        for r in sorted_rules
                    ],
                )
            )

        # 2. Project active checkpoint-rule recurring dates across [from_utc, to_utc]
        #    respecting organization working_days (non-working days shift to next working day).
        if status is None and due_state != CalendarDueState.COMPLETED:
            rule_pairs = await self.repo.list_calendar_active_rules_in_range(
                auth.organization_id,
                from_at=from_utc,
                to_at=to_utc,
                asset_id=asset_id,
                matching_location_ids=matching_locations,
                assignment_batch_id=assignment_batch_id,
                pm_schedule_id=pm_schedule_id,
                assignee_type=assignee_type,
                assignee_user_id=assignee_user_id,
                assignee_team_id=assignee_team_id,
                visibility_scope=auth.visibility_scope,
                caller_user_id=auth.user_id,
                caller_team_ids=auth.team_ids,
                accessible_asset_ids=auth.accessible_asset_ids,
            )
            grouped_rules: dict[
                tuple[UUID, datetime], tuple[PmSchedule, list[ScheduleCheckpointRule]]
            ] = {}
            grouped_is_projected: dict[tuple[UUID, datetime], bool] = {}
            bucket_lists: dict[tuple[UUID, datetime], list[ScheduleCheckpointRule]] = defaultdict(
                list
            )
            emitted_rule_dates: set[tuple[UUID, UUID, date]] = set(covered_rule_dates)
            max_projection_steps = MAX_CALENDAR_RANGE_DAYS + 2
            for sched, rule in rule_pairs:
                assert rule.next_due_at is not None
                if sched.asset_id in archived_asset_set:
                    continue
                if checklist_template_id is not None and rule.checklist_template_id != checklist_template_id:
                    continue
                if interval_unit is not None and IntervalUnit(rule.interval_unit) != interval_unit:
                    continue
                tz = validate_iana_timezone(sched.timezone or "UTC")
                today_local_date = now_utc.astimezone(tz).date()
                cursor = _normalize_utc(rule.next_due_at)
                for step in range(max_projection_steps):
                    if cursor > to_utc:
                        break
                    display_due = _shift_to_next_working_day(cursor, tz, working_days_set)
                    display_local_date = display_due.astimezone(tz).date()
                    already_emitted = (sched.id, rule.id, display_local_date) in emitted_rule_dates
                    should_emit = (
                        from_utc <= display_due <= to_utc
                        and not already_emitted
                        and (step == 0 or display_local_date >= today_local_date)
                    )
                    if should_emit:
                        emitted_rule_dates.add((sched.id, rule.id, display_local_date))
                        key = (sched.id, display_due)
                        bucket_lists[key].append(rule)
                        grouped_rules[key] = (sched, bucket_lists[key])
                        grouped_is_projected[key] = (
                            grouped_is_projected.get(key, True) and step > 0
                        )
                    cursor = add_time_based_interval(
                        base_utc=cursor,
                        interval_value=rule.interval_value,
                        interval_unit=rule.interval_unit,
                        tz_name=sched.timezone or "UTC",
                        frequency_type=rule.frequency_type,
                    )

            for (sched_id, rule_due_utc), (sched, rules) in grouped_rules.items():
                is_projected_cycle = grouped_is_projected.get((sched_id, rule_due_utc), False)
                if is_projected_cycle:
                    tz = validate_iana_timezone(sched.timezone or "UTC")
                    if rule_due_utc.astimezone(tz).date() == now_utc.astimezone(tz).date():
                        item_due_state, is_overdue = CalendarDueState.DUE, False
                    else:
                        item_due_state, is_overdue = CalendarDueState.UPCOMING, False
                else:
                    tz = validate_iana_timezone(sched.timezone or "UTC")
                    item_due_state, is_overdue = _derive_rule_due_state(rule_due_utc, now_utc, tz)
                if due_state is not None and item_due_state != due_state:
                    continue
                sorted_sched_rules = sorted(rules, key=lambda r: (r.display_order, str(r.id)))
                if checklist_template_id is not None:
                    sorted_sched_rules = [
                        r
                        for r in sorted_sched_rules
                        if r.checklist_template_id == checklist_template_id
                    ]
                if interval_unit is not None:
                    sorted_sched_rules = [
                        r
                        for r in sorted_sched_rules
                        if IntervalUnit(r.interval_unit) == interval_unit
                    ]
                if not sorted_sched_rules:
                    continue
                calendar_items.append(
                    PmCalendarItemOut(
                        item_type=CalendarItemType.SCHEDULED_RULE_DUE,
                        due_at=rule_due_utc,
                        due_state=item_due_state,
                        is_overdue=is_overdue,
                        organization_id=sched.organization_id,
                        assignment_batch_id=sched.assignment_batch_id,
                        pm_schedule_id=sched.id,
                        schedule_code=sched.schedule_code,
                        asset_id=sched.asset_id,
                        asset_code_snapshot=sched.asset_code_snapshot,
                        asset_name_snapshot=sched.asset_name_snapshot,
                        location_id_snapshot=sched.location_id_snapshot,
                        checklist_template_id=sched.checklist_template_id,
                        checklist_template_version_id=sched.checklist_template_version_id,
                        checklist_template_code_snapshot=sched.checklist_template_code_snapshot,
                        checklist_template_name_snapshot=sched.checklist_template_name_snapshot,
                        checklist_version_number_snapshot=sched.checklist_version_number_snapshot,
                        is_multi_checklist=(
                            len({r.checklist_template_version_id for r in sorted_sched_rules}) > 1
                        ),
                        checklist_sources_snapshot=_serialize_checklist_sources_snapshot(
                            build_checklist_sources_snapshot(sorted_sched_rules)[0],
                            fallback_template_id=sorted_sched_rules[0].checklist_template_id,
                            fallback_version_id=(
                                sorted_sched_rules[0].checklist_template_version_id
                            ),
                            fallback_code=sorted_sched_rules[0].checklist_template_code_snapshot,
                            fallback_name=sorted_sched_rules[0].checklist_template_name_snapshot,
                            fallback_version_number=(
                                sorted_sched_rules[0].checklist_version_number_snapshot
                            ),
                        ),
                        assignee_type=AssigneeType(sched.assignee_type),
                        assignee_user_id=sched.assignee_user_id,
                        assignee_team_id=sched.assignee_team_id,
                        assignee_name_snapshot=sched.assignee_name_snapshot,
                        timezone_snapshot=sched.timezone,
                        occurrence_id=None,
                        occurrence_code=None,
                        occurrence_status=None,
                        trigger_reason=None,
                        work_order_id=None,
                        checkpoint_count=len(sorted_sched_rules),
                        checkpoints=[
                            CalendarCheckpointPreviewOut(
                                schedule_checkpoint_rule_id=r.id,
                                template_checkpoint_id=r.template_checkpoint_id,
                                checklist_template_id=r.checklist_template_id,
                                checklist_template_version_id=r.checklist_template_version_id,
                                checklist_template_code_snapshot=(
                                    r.checklist_template_code_snapshot
                                ),
                                checklist_template_name_snapshot=(
                                    r.checklist_template_name_snapshot
                                ),
                                checklist_version_number_snapshot=(
                                    r.checklist_version_number_snapshot
                                ),
                                checkpoint_code_snapshot=r.checkpoint_code_snapshot,
                                group_name_snapshot=r.group_name_snapshot,
                                prompt_snapshot=r.prompt_snapshot,
                                is_required_snapshot=r.is_required_snapshot,
                                frequency_type=FrequencyType(r.frequency_type),
                                interval_value=r.interval_value,
                                interval_unit=IntervalUnit(r.interval_unit),
                                photo_evidence_policy=EvidencePolicy(r.photo_evidence_policy),
                                video_evidence_policy=EvidencePolicy(r.video_evidence_policy),
                                document_evidence_policy=EvidencePolicy(r.document_evidence_policy),
                                rule_due_at=rule_due_utc,
                            )
                            for r in sorted_sched_rules
                        ],
                    )
                )

        # Deterministic chronological ordering (occurrences before rule previews on tie)
        calendar_items.sort(
            key=lambda item: (
                _normalize_utc(item.due_at),
                0 if item.item_type == CalendarItemType.OCCURRENCE else 1,
                str(item.pm_schedule_id),
                str(item.occurrence_id or ""),
            )
        )
        total = len(calendar_items)
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        start = (page - 1) * page_size
        paged_items = calendar_items[start : start + page_size]

        return PmCalendarResponse(
            from_at=from_utc,
            to_at=to_utc,
            working_days=sorted(working_days_set),
            items=paged_items,
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_today_assignment_summary(
        self,
        *,
        user_authorization: str | None,
        asset_id: UUID | None = None,
        checklist_template_id: UUID | None = None,
        interval_unit: IntervalUnit | None = None,
        assignee_user_id: UUID | None = None,
        from_at: datetime | None = None,
        to_at: datetime | None = None,
    ) -> PmTodaySummaryResponse:
        """Aggregate persisted due/assigned checkpoints by machine for Today panel."""
        now_utc = datetime.now(timezone.utc)
        win_start = _normalize_utc(
            from_at or now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
        )
        win_end = _normalize_utc(
            to_at or now_utc.replace(hour=23, minute=59, second=59, microsecond=999999)
        )
        cal = await self.get_calendar(
            user_authorization=user_authorization,
            from_at=win_start,
            to_at=win_end,
            asset_id=asset_id,
            checklist_template_id=checklist_template_id,
            interval_unit=interval_unit,
            assignee_user_id=assignee_user_id,
            page=1,
            page_size=200,
        )
        include_completed = from_at is not None or to_at is not None
        by_asset: dict[UUID, TodayAssignedMachineSummaryOut] = {}
        seen_rule_ids: dict[UUID, set[UUID]] = defaultdict(set)
        for item in cal.items:
            if not include_completed and item.due_state == CalendarDueState.COMPLETED:
                continue
            bucket = by_asset.get(item.asset_id)
            if bucket is None:
                bucket = TodayAssignedMachineSummaryOut(
                    asset_id=item.asset_id,
                    asset_code_snapshot=item.asset_code_snapshot,
                    asset_name_snapshot=item.asset_name_snapshot,
                    pm_schedule_id=item.pm_schedule_id,
                    schedule_code=item.schedule_code,
                    assignee_type=item.assignee_type,
                    assignee_name_snapshot=item.assignee_name_snapshot,
                    due_checkpoint_count=0,
                    overdue_count=0,
                    checkpoints=[],
                )
                by_asset[item.asset_id] = bucket
            for cp in item.checkpoints:
                if cp.schedule_checkpoint_rule_id in seen_rule_ids[item.asset_id]:
                    continue
                seen_rule_ids[item.asset_id].add(cp.schedule_checkpoint_rule_id)
                bucket.checkpoints.append(cp)
                bucket.due_checkpoint_count += 1
                if item.is_overdue:
                    bucket.overdue_count += 1

        machines = sorted(
            by_asset.values(),
            key=lambda m: (
                (m.asset_name_snapshot or m.asset_code_snapshot or "").lower(),
                str(m.asset_id),
            ),
        )
        return PmTodaySummaryResponse(
            as_of=now_utc,
            window_start=win_start,
            window_end=win_end,
            machine_count=len(machines),
            total_checkpoint_count=sum(m.due_checkpoint_count for m in machines),
            machines=machines,
        )

    async def export_calendar_csv(
        self,
        *,
        user_authorization: str | None,
        from_at: datetime,
        to_at: datetime,
        asset_id: UUID | None = None,
        location_id: UUID | None = None,
        assignment_batch_id: UUID | None = None,
        pm_schedule_id: UUID | None = None,
        checklist_template_id: UUID | None = None,
        interval_unit: IntervalUnit | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        status: OccurrenceStatus | None = None,
        due_state: CalendarDueState | None = None,
    ) -> tuple[str, str]:
        """Export persisted Calendar/Agenda rows as CSV for the requested filters."""
        cal = await self.get_calendar(
            user_authorization=user_authorization,
            from_at=from_at,
            to_at=to_at,
            asset_id=asset_id,
            location_id=location_id,
            assignment_batch_id=assignment_batch_id,
            pm_schedule_id=pm_schedule_id,
            checklist_template_id=checklist_template_id,
            interval_unit=interval_unit,
            assignee_type=assignee_type,
            assignee_user_id=assignee_user_id,
            assignee_team_id=assignee_team_id,
            status=status,
            due_state=due_state,
            page=1,
            page_size=200,
        )
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "due_at",
                "item_type",
                "due_state",
                "asset_code",
                "asset_name",
                "schedule_code",
                "checklist_name",
                "assignee_type",
                "assignee_name",
                "checkpoint_code",
                "checkpoint_prompt",
                "compulsory",
                "frequency",
                "photo_evidence",
                "video_evidence",
                "document_evidence",
            ]
        )
        for item in cal.items:
            for cp in item.checkpoints:
                writer.writerow(
                    [
                        item.due_at.isoformat(),
                        item.item_type.value,
                        item.due_state.value,
                        item.asset_code_snapshot or "",
                        item.asset_name_snapshot or "",
                        item.schedule_code or "",
                        item.checklist_template_name_snapshot,
                        item.assignee_type.value,
                        item.assignee_name_snapshot or "",
                        cp.checkpoint_code_snapshot,
                        cp.prompt_snapshot,
                        "YES" if cp.is_required_snapshot else "NO",
                        f"Every {cp.interval_value} {cp.interval_unit.value}",
                        cp.photo_evidence_policy.value,
                        cp.video_evidence_policy.value,
                        cp.document_evidence_policy.value,
                    ]
                )
        from_iso = cal.from_at.date().isoformat()
        to_iso = cal.to_at.date().isoformat()
        filename = f"pm-assignments-{from_iso}-to-{to_iso}.csv"
        return buf.getvalue(), filename

    async def get_evaluator_diagnostics(
        self,
        *,
        user_authorization: str | None,
    ) -> PmEvaluatorDiagnosticsOut:
        """Return lightweight persisted scheduler diagnostics for scoped operators."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.occurrences.view_scoped",
        )
        assert auth.organization_id is not None
        now_utc = datetime.now(timezone.utc)
        stats = await self.repo.get_evaluator_diagnostics(
            auth.organization_id,
            now_utc=now_utc,
            accessible_asset_ids=auth.accessible_asset_ids,
        )
        return PmEvaluatorDiagnosticsOut(**stats, as_of=now_utc)

    async def retry_occurrence_generation(
        self,
        *,
        user_authorization: str | None,
        occurrence_id: UUID,
        reason: str | None = None,
    ) -> ScheduleOccurrenceDetailOut:
        """Authorized manual retry of Work Order generation for a PM occurrence (OD-4.4)."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.occurrences.retry_generation",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        occ = await self.repo.get_occurrence_by_id(
            auth.organization_id,
            occurrence_id,
        )
        if occ is None:
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        if auth.accessible_asset_ids is not None and occ.asset_id not in set(
            auth.accessible_asset_ids
        ):
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        if not _is_caller_assigned(
            assignee_type=occ.assignee_type,
            assignee_user_id=occ.assignee_user_id,
            assignee_team_id=occ.assignee_team_id,
            auth=auth,
        ):
            raise OccurrenceNotFoundError("PM occurrence was not found.")

        reconciler = PmReconciliationService(self.session)
        updated = await reconciler.retry_occurrence_generation(
            organization_id=auth.organization_id,
            occurrence_id=occurrence_id,
            reason=reason,
        )
        return _serialize_occurrence_detail(updated, datetime.now(timezone.utc))

    async def reissue_cancelled_occurrence(
        self,
        *,
        user_authorization: str | None,
        occurrence_id: UUID,
        reason: str | None = None,
    ) -> ScheduleOccurrenceDetailOut:
        """Authorized reissue of a replacement occurrence from a CANCELLED occurrence (OD-4.4)."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.occurrences.reissue",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        occ = await self.repo.get_occurrence_by_id(
            auth.organization_id,
            occurrence_id,
        )
        if occ is None:
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        if auth.accessible_asset_ids is not None and occ.asset_id not in set(
            auth.accessible_asset_ids
        ):
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        if not _is_caller_assigned(
            assignee_type=occ.assignee_type,
            assignee_user_id=occ.assignee_user_id,
            assignee_team_id=occ.assignee_team_id,
            auth=auth,
        ):
            raise OccurrenceNotFoundError("PM occurrence was not found.")

        reconciler = PmReconciliationService(self.session)
        replacement = await reconciler.reissue_cancelled_occurrence(
            organization_id=auth.organization_id,
            occurrence_id=occurrence_id,
            reason=reason,
        )
        return _serialize_occurrence_detail(replacement, datetime.now(timezone.utc))

    async def skip_occurrence(
        self,
        *,
        user_authorization: str | None,
        occurrence_id: UUID,
        reason: str | None = None,
        now: datetime | None = None,
    ) -> ScheduleOccurrenceDetailOut:
        """Authorized skip of an eligible PM occurrence under Option A (OD-4.5A)."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.occurrences.skip",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        occ = await self.repo.get_occurrence_by_id(
            auth.organization_id,
            occurrence_id,
        )
        if occ is None:
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        if auth.accessible_asset_ids is not None and occ.asset_id not in set(
            auth.accessible_asset_ids
        ):
            raise OccurrenceNotFoundError("PM occurrence was not found.")
        if not _is_caller_assigned(
            assignee_type=occ.assignee_type,
            assignee_user_id=occ.assignee_user_id,
            assignee_team_id=occ.assignee_team_id,
            auth=auth,
        ):
            raise OccurrenceNotFoundError("PM occurrence was not found.")

        # For CANCELLED occurrences with a linked Core Work Order, confirm outside DB locks
        # (fail-closed) that Core confirms the exact same Work Order in status CANCELLED.
        if occ.status == OccurrenceStatus.CANCELLED.value and occ.work_order_id is not None:
            lookup = await self.core_client.lookup_pm_work_order(
                organization_id=auth.organization_id,
                pm_occurrence_id=occ.id,
            )
            if not lookup.found:
                raise ConflictError(
                    f"Cannot skip occurrence '{occ.occurrence_code}' because Core lookup "
                    f"could not confirm linked Work Order '{occ.work_order_id}'."
                )
            if lookup.work_order_id != occ.work_order_id:
                raise ConflictError(
                    f"Cannot skip occurrence '{occ.occurrence_code}' because Core returned "
                    f"mismatched Work Order '{lookup.work_order_id}' "
                    f"(expected '{occ.work_order_id}')."
                )
            if lookup.status != "CANCELLED":
                raise ConflictError(
                    f"Cannot skip occurrence '{occ.occurrence_code}' because linked Core "
                    f"Work Order '{lookup.work_order_id}' is in status '{lookup.status}' "
                    "(must be CANCELLED)."
                )

        reconciler = PmReconciliationService(self.session)
        skipped = await reconciler.skip_occurrence(
            organization_id=auth.organization_id,
            occurrence_id=occurrence_id,
            actor_user_id=auth.user_id,
            reason=reason,
            now=now,
        )
        return _serialize_occurrence_detail(skipped, now or datetime.now(timezone.utc))
