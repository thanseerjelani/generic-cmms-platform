"""Domain service orchestrating PM Assignment Batches and Asset-Level PM Schedules.

Central architectural invariant (V1):
One Assignment Batch -> One primary Technician OR Team -> One common batch-level
checkpoint & Time Based frequency configuration -> N selected Assets ->
N independent Asset-Level PM Schedules initialized with identical copies of
those batch-level checkpoint rules.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timezone
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import structlog
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AuthorizationError
from app.integrations.core_domain.client import (
    CoreAssetValidation,
    CoreAssignmentValidationResult,
    CoreAuthContext,
    CoreCheckpointSnapshot,
    CoreDomainClient,
    CoreTemplateVersionSnapshot,
)
from app.modules.preventive_maintenance.code_generator import (
    generate_batch_code,
    generate_schedule_code,
)
from app.modules.preventive_maintenance.domain.recurrence import compute_first_due_at
from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    BatchAssetActivationStatus,
    BatchAssetValidationStatus,
    BatchStatus,
    CheckpointResponseType,
    EvidencePolicy,
    FirstDueMode,
    FrequencyType,
    IntervalUnit,
    OccurrenceTriggerReason,
    ScheduleStatus,
    SkippedCycleReason,
    TimezoneSource,
)
from app.modules.preventive_maintenance.exceptions import (
    AssignmentActivationBlockedError,
    AssignmentBatchNotFoundError,
    AssignmentBatchStateError,
    AssignmentRuleInconsistencyError,
    AssignmentValidationError,
    PmScheduleNotFoundError,
)
from app.modules.preventive_maintenance.models.assignment import (
    AssignmentBatch,
    AssignmentBatchAsset,
    AssignmentBatchChecklistSource,
    AssignmentBatchCheckpointRule,
    PmSchedule,
    ScheduleCheckpointRule,
)
from app.modules.preventive_maintenance.repositories.assignment_repository import (
    PmAssignmentRepository,
)
from app.modules.preventive_maintenance.schemas.assignment import (
    ActivateAssignmentBatchRequest,
    AssetValidationReportOut,
    AssignmentBatchAssetOut,
    AssignmentBatchChecklistSourceOut,
    AssignmentBatchCheckpointRuleOut,
    AssignmentBatchCreateRequest,
    AssignmentBatchDetailOut,
    AssignmentBatchListResponse,
    AssignmentBatchSummaryOut,
    AssignmentBatchUpdateRequest,
    AssignmentBatchValidationResponse,
    CheckpointRuleConfigInput,
    CheckpointRuleValidationOut,
    PmScheduleDetailOut,
    PmScheduleListResponse,
    PmScheduleSummaryOut,
    ScheduleCheckpointRuleOut,
)

logger = structlog.get_logger(__name__)

VALID_INTERVAL_UNITS: frozenset[str] = frozenset(u.value for u in IntervalUnit)
VALID_EVIDENCE_POLICIES: frozenset[str] = frozenset(p.value for p in EvidencePolicy)
MULTI_CHECKLIST_COMPATIBILITY_ERROR = (
    "Multi-Checklist Assignment Batches preserve per-checkpoint source provenance but cannot yet "
    "be activated until downstream Schedule Occurrence and Core Work Order multi-checklist "
    "snapshot support is implemented."
)

RuleSignature = tuple[str, int, str, bool, str, str, str]
RULE_SIGNATURE_FIELD_NAMES: tuple[str, ...] = (
    "frequency_type",
    "interval_value",
    "interval_unit",
    "is_required_snapshot",
    "photo_evidence_policy",
    "video_evidence_policy",
    "document_evidence_policy",
)


def _rule_signature(
    rule: AssignmentBatchCheckpointRule | ScheduleCheckpointRule,
) -> RuleSignature:
    """Return the canonical 7-field configuration signature for consistency checks."""
    return (
        rule.frequency_type,
        rule.interval_value,
        rule.interval_unit,
        bool(rule.is_required_snapshot),
        rule.photo_evidence_policy,
        rule.video_evidence_policy,
        rule.document_evidence_policy,
    )


def _resolve_checkpoint_rules(
    checkpoint_rules: list[CheckpointRuleConfigInput],
    existing_by_cp: dict[UUID, AssignmentBatchCheckpointRule] | None = None,
) -> list[tuple[CheckpointRuleConfigInput, str, str, str]]:
    """Resolve Photo, Video, and Document evidence policies for batch/schedule persistence.

    - New configurations default omitted evidence fields to ``DISABLED``.
    - Draft updates preserve existing configured policies on retained checkpoints
      when the caller omits those fields, while applying any explicitly supplied
      values (including explicit ``DISABLED``).
    """
    resolved: list[tuple[CheckpointRuleConfigInput, str, str, str]] = []
    for rule_input in checkpoint_rules:
        existing = (
            existing_by_cp.get(rule_input.template_checkpoint_id)
            if existing_by_cp is not None
            else None
        )
        fields_set = rule_input.model_fields_set
        photo = (
            rule_input.photo_evidence_policy.value
            if "photo_evidence_policy" in fields_set or existing is None
            else existing.photo_evidence_policy
        )
        video = (
            rule_input.video_evidence_policy.value
            if "video_evidence_policy" in fields_set or existing is None
            else existing.video_evidence_policy
        )
        document = (
            rule_input.document_evidence_policy.value
            if "document_evidence_policy" in fields_set or existing is None
            else existing.document_evidence_policy
        )
        resolved.append((rule_input, photo, video, document))
    return resolved


def _validate_iana_tz(tz_name: str | None, fallback: str = "UTC") -> str:
    candidate = (tz_name or "").strip()
    if candidate:
        try:
            ZoneInfo(candidate)
            return candidate
        except (ZoneInfoNotFoundError, KeyError, ValueError):
            pass
    return fallback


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
        return assignee_user_id == auth.user_id
    if assignee_type == AssigneeType.TEAM.value:
        return assignee_team_id in set(auth.team_ids)
    return False


# ── Serializers ───────────────────────────────────────────────────────────────


def _serialize_batch_source(
    source: AssignmentBatchChecklistSource,
) -> AssignmentBatchChecklistSourceOut:
    return AssignmentBatchChecklistSourceOut(
        id=source.id,
        assignment_batch_id=source.assignment_batch_id,
        checklist_template_id=source.checklist_template_id,
        checklist_template_version_id=source.checklist_template_version_id,
        checklist_template_code_snapshot=source.checklist_template_code_snapshot,
        checklist_template_name_snapshot=source.checklist_template_name_snapshot,
        checklist_version_number_snapshot=source.checklist_version_number_snapshot,
        display_order=source.display_order,
        created_at=source.created_at,
    )


def _serialize_batch_checkpoint_rule(
    rule: AssignmentBatchCheckpointRule,
) -> AssignmentBatchCheckpointRuleOut:
    return AssignmentBatchCheckpointRuleOut(
        id=rule.id,
        assignment_batch_id=rule.assignment_batch_id,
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
        created_at=rule.created_at,
        updated_at=rule.updated_at,
    )


def _serialize_rule(rule: ScheduleCheckpointRule) -> ScheduleCheckpointRuleOut:
    return ScheduleCheckpointRuleOut(
        id=rule.id,
        pm_schedule_id=rule.pm_schedule_id,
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
        is_active=rule.is_active,
        first_due_at=rule.first_due_at,
        last_completed_at=rule.last_completed_at,
        next_due_at=rule.next_due_at,
        missed_cycles_count=rule.missed_cycles_count,
        last_missed_at=rule.last_missed_at,
        last_catchup_at=rule.last_catchup_at,
        created_at=rule.created_at,
        updated_at=rule.updated_at,
    )


def _serialize_schedule_summary(schedule: PmSchedule) -> PmScheduleSummaryOut:
    return PmScheduleSummaryOut(
        id=schedule.id,
        schedule_code=schedule.schedule_code,
        organization_id=schedule.organization_id,
        assignment_batch_id=schedule.assignment_batch_id,
        asset_id=schedule.asset_id,
        asset_code_snapshot=schedule.asset_code_snapshot,
        asset_name_snapshot=schedule.asset_name_snapshot,
        location_id_snapshot=schedule.location_id_snapshot,
        checklist_template_id=schedule.checklist_template_id,
        checklist_template_version_id=schedule.checklist_template_version_id,
        checklist_template_code_snapshot=schedule.checklist_template_code_snapshot,
        checklist_template_name_snapshot=schedule.checklist_template_name_snapshot,
        checklist_version_number_snapshot=schedule.checklist_version_number_snapshot,
        assignee_type=AssigneeType(schedule.assignee_type),
        assignee_user_id=schedule.assignee_user_id,
        assignee_team_id=schedule.assignee_team_id,
        assignee_name_snapshot=schedule.assignee_name_snapshot,
        effective_start_date=schedule.effective_start_date,
        first_due_mode=FirstDueMode(schedule.first_due_mode),
        timezone=schedule.timezone,
        timezone_source=TimezoneSource(schedule.timezone_source),
        status=ScheduleStatus(schedule.status),
        checkpoint_rule_count=len(schedule.checkpoint_rules),
        activated_at=schedule.activated_at,
        paused_at=schedule.paused_at,
        resumed_at=schedule.resumed_at,
        archived_at=schedule.archived_at,
        last_evaluated_at=schedule.last_evaluated_at,
        next_evaluation_due_at=schedule.next_evaluation_due_at,
        missed_cycles_total=schedule.missed_cycles_total,
        created_by_user_id=schedule.created_by_user_id,
        updated_by_user_id=schedule.updated_by_user_id,
        created_at=schedule.created_at,
        updated_at=schedule.updated_at,
    )


def _serialize_schedule_detail(schedule: PmSchedule) -> PmScheduleDetailOut:
    summary = _serialize_schedule_summary(schedule)
    ordered_rules = sorted(schedule.checkpoint_rules, key=lambda r: r.display_order)
    return PmScheduleDetailOut(
        **summary.model_dump(),
        checkpoint_rules=[_serialize_rule(r) for r in ordered_rules],
    )


def _serialize_batch_asset(item: AssignmentBatchAsset) -> AssignmentBatchAssetOut:
    return AssignmentBatchAssetOut(
        id=item.id,
        assignment_batch_id=item.assignment_batch_id,
        asset_id=item.asset_id,
        asset_code_snapshot=item.asset_code_snapshot,
        asset_name_snapshot=item.asset_name_snapshot,
        validation_status=BatchAssetValidationStatus(item.validation_status),
        activation_status=BatchAssetActivationStatus(item.activation_status),
        validation_error=item.validation_error,
        pm_schedule_id=item.pm_schedule_id,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _serialize_batch_summary(
    batch: AssignmentBatch,
    *,
    scoped_asset_ids: set[UUID] | None = None,
) -> AssignmentBatchSummaryOut:
    visible_assets = [
        ba
        for ba in batch.batch_assets
        if scoped_asset_ids is None or ba.asset_id in scoped_asset_ids
    ]
    return AssignmentBatchSummaryOut(
        id=batch.id,
        batch_code=batch.batch_code,
        organization_id=batch.organization_id,
        name=batch.name,
        description=batch.description,
        checklist_template_id=batch.checklist_template_id,
        checklist_template_version_id=batch.checklist_template_version_id,
        checklist_template_code_snapshot=batch.checklist_template_code_snapshot,
        checklist_template_name_snapshot=batch.checklist_template_name_snapshot,
        checklist_version_number_snapshot=batch.checklist_version_number_snapshot,
        assignee_type=AssigneeType(batch.assignee_type),
        assignee_user_id=batch.assignee_user_id,
        assignee_team_id=batch.assignee_team_id,
        assignee_name_snapshot=batch.assignee_name_snapshot,
        effective_start_date=batch.effective_start_date,
        first_due_mode=FirstDueMode(batch.first_due_mode),
        status=BatchStatus(batch.status),
        asset_count=len(visible_assets),
        checkpoint_rule_count=len(batch.checkpoint_rules),
        valid_asset_count=sum(
            1
            for ba in visible_assets
            if ba.validation_status == BatchAssetValidationStatus.VALID.value
        ),
        active_asset_count=sum(
            1
            for ba in visible_assets
            if ba.activation_status == BatchAssetActivationStatus.ACTIVE.value
        ),
        rejected_asset_count=sum(
            1
            for ba in visible_assets
            if ba.activation_status == BatchAssetActivationStatus.REJECTED.value
        ),
        activated_at=batch.activated_at,
        activated_by_user_id=batch.activated_by_user_id,
        paused_at=batch.paused_at,
        resumed_at=batch.resumed_at,
        resumed_by_user_id=batch.resumed_by_user_id,
        archived_at=batch.archived_at,
        created_by_user_id=batch.created_by_user_id,
        updated_by_user_id=batch.updated_by_user_id,
        created_at=batch.created_at,
        updated_at=batch.updated_at,
        is_multi_checklist=(
            len({s.checklist_template_version_id for s in batch.checklist_sources}) > 1
        ),
        checklist_sources=[
            _serialize_batch_source(s)
            for s in sorted(batch.checklist_sources, key=lambda s: (s.display_order, str(s.id)))
        ],
        activation_compatibility_blocked=False,
        activation_compatibility_reason=None,
    )


def _serialize_batch_detail(
    batch: AssignmentBatch,
    *,
    scoped_asset_ids: set[UUID] | None = None,
) -> AssignmentBatchDetailOut:
    summary = _serialize_batch_summary(batch, scoped_asset_ids=scoped_asset_ids)
    ordered_batch_rules = sorted(batch.checkpoint_rules, key=lambda r: r.display_order)
    visible_assets = [
        ba
        for ba in batch.batch_assets
        if scoped_asset_ids is None or ba.asset_id in scoped_asset_ids
    ]
    visible_schedules = [
        s
        for s in batch.schedules
        if scoped_asset_ids is None or s.asset_id in scoped_asset_ids
    ]
    return AssignmentBatchDetailOut(
        **summary.model_dump(),
        checkpoint_rules=[_serialize_batch_checkpoint_rule(r) for r in ordered_batch_rules],
        batch_assets=[_serialize_batch_asset(ba) for ba in visible_assets],
        schedules=[_serialize_schedule_detail(s) for s in visible_schedules],
    )


# ── Service Implementation ────────────────────────────────────────────────────


class PmAssignmentService:
    """Service coordinating Core validation and PM schema persistence."""

    def __init__(
        self,
        repo: PmAssignmentRepository,
        core_client: CoreDomainClient,
    ) -> None:
        self.repo = repo
        self.core_client = core_client

    @property
    def session(self) -> AsyncSession:
        return self.repo.session

    # ── Create Draft Assignment Batch ─────────────────────────────────────────

    @staticmethod
    def _resolve_multi_template_snapshots(
        core_val: CoreAssignmentValidationResult,
        checkpoint_rules: list[CheckpointRuleConfigInput],
    ) -> tuple[
        CoreTemplateVersionSnapshot,
        list[CoreTemplateVersionSnapshot],
        dict[UUID, CoreCheckpointSnapshot],
        dict[UUID, CoreTemplateVersionSnapshot],
    ]:
        snapshots = list(core_val.template_snapshots)
        if not snapshots and core_val.template_snapshot is not None:
            snapshots = [core_val.template_snapshot]
        if not snapshots:
            raise AssignmentValidationError(
                core_val.template_error or "Selected checklist template version is not eligible.",
                detail={"error_code": core_val.template_error_code},
            )

        snaps_by_version: dict[UUID, CoreTemplateVersionSnapshot] = {
            s.version_id: s for s in snapshots
        }
        cp_by_id: dict[UUID, CoreCheckpointSnapshot] = {}
        cp_source_by_id: dict[UUID, CoreTemplateVersionSnapshot] = {}
        for snap in snapshots:
            for cp in snap.checkpoints:
                cp_by_id[cp.template_checkpoint_id] = cp
                cp_source_by_id[cp.template_checkpoint_id] = snap

        unknown_cps: list[str] = []
        used_versions_ordered: list[CoreTemplateVersionSnapshot] = []
        seen_versions: set[UUID] = set()
        for rule_input in checkpoint_rules:
            cp_snap = cp_by_id.get(rule_input.template_checkpoint_id)
            src_snap = cp_source_by_id.get(rule_input.template_checkpoint_id)
            if cp_snap is None or src_snap is None:
                unknown_cps.append(str(rule_input.template_checkpoint_id))
                continue
            if (
                rule_input.checklist_template_version_id is not None
                and rule_input.checklist_template_version_id != src_snap.version_id
            ):
                if rule_input.checklist_template_version_id not in snaps_by_version:
                    unknown_cps.append(str(rule_input.template_checkpoint_id))
                    continue
                target_snap = snaps_by_version[rule_input.checklist_template_version_id]
                if not any(
                    c.template_checkpoint_id == rule_input.template_checkpoint_id
                    for c in target_snap.checkpoints
                ):
                    unknown_cps.append(str(rule_input.template_checkpoint_id))
                    continue
                src_snap = target_snap
            if src_snap.version_id not in seen_versions:
                seen_versions.add(src_snap.version_id)
                used_versions_ordered.append(src_snap)

        if unknown_cps:
            raise AssignmentValidationError(
                "One or more selected checkpoints do not belong to the published "
                "template version(s).",
                detail={"unknown_checkpoint_ids": sorted(set(unknown_cps))},
            )

        if not used_versions_ordered:
            used_versions_ordered = [snapshots[0]]
        return used_versions_ordered[0], used_versions_ordered, cp_by_id, cp_source_by_id

    async def _replace_batch_checklist_sources(
        self,
        *,
        batch: AssignmentBatch,
        used_snapshots: list[CoreTemplateVersionSnapshot],
        clear_existing: bool = True,
    ) -> None:
        if clear_existing:
            for existing_src in list(batch.checklist_sources):
                await self.session.delete(existing_src)
            batch.checklist_sources.clear()
            await self.session.flush()
        for order_idx, snap in enumerate(used_snapshots, start=1):
            src = AssignmentBatchChecklistSource(
                assignment_batch_id=batch.id,
                organization_id=batch.organization_id,
                checklist_template_id=snap.template_id,
                checklist_template_version_id=snap.version_id,
                checklist_template_code_snapshot=snap.template_code,
                checklist_template_name_snapshot=snap.template_name,
                checklist_version_number_snapshot=snap.version_number,
                display_order=order_idx,
            )
            self.session.add(src)
        await self.session.flush()

    @staticmethod
    def _batch_source_version_ids(batch: AssignmentBatch) -> list[UUID]:
        ordered: list[UUID] = []
        seen: set[UUID] = set()
        for src in sorted(batch.checklist_sources, key=lambda s: (s.display_order, str(s.id))):
            if src.checklist_template_version_id not in seen:
                seen.add(src.checklist_template_version_id)
                ordered.append(src.checklist_template_version_id)
        if not ordered:
            ordered.append(batch.checklist_template_version_id)
        return ordered

    async def create_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        payload: AssignmentBatchCreateRequest,
    ) -> AssignmentBatchDetailOut:
        """Validate via Core, store batch-level common rules, and expand to 1 schedule/asset."""
        resolved_version_ids = payload.resolved_version_ids()
        core_val = await self.core_client.validate_assignment(
            user_authorization=user_authorization,
            required_permission="pm.assignments.create",
            checklist_template_version_id=resolved_version_ids[0],
            checklist_template_version_ids=resolved_version_ids,
            assignee_type=payload.assignee_type.value,
            assignee_user_id=payload.assignee_user_id,
            assignee_team_id=payload.assignee_team_id,
            asset_ids=payload.asset_ids,
        )

        auth = core_val.auth
        assert auth.user_id is not None and auth.organization_id is not None
        org_id = auth.organization_id
        actor_id = auth.user_id
        org_tz = _validate_iana_tz(auth.organization_timezone, "UTC")

        if not core_val.template_valid or (
            core_val.template_snapshot is None and not core_val.template_snapshots
        ):
            raise AssignmentValidationError(
                core_val.template_error or "Selected checklist template version is not eligible.",
                detail={"error_code": core_val.template_error_code},
            )

        if not core_val.assignee_valid:
            raise AssignmentValidationError(
                core_val.assignee_error or "Selected primary assignee is not eligible.",
                detail={"error_code": core_val.assignee_error_code},
            )

        template_snap, used_snapshots, cp_by_id, cp_source_by_id = (
            self._resolve_multi_template_snapshots(core_val, payload.checkpoint_rules)
        )

        assets_by_id: dict[UUID, CoreAssetValidation] = {a.asset_id: a for a in core_val.assets}
        eligible_count = sum(1 for a in core_val.assets if a.eligible)
        if eligible_count == 0:
            error_codes = {a.error_code for a in core_val.assets}
            if error_codes == {"ASSET_OUT_OF_SCOPE"}:
                raise AuthorizationError(
                    "All selected assets are outside the caller's permitted location scope."
                )
            raise AssignmentValidationError(
                "No selected assets are eligible for PM assignment.",
                detail={
                    "assets": [
                        {
                            "asset_id": str(a.asset_id),
                            "error_code": a.error_code,
                            "error_message": a.error_message,
                        }
                        for a in core_val.assets
                    ]
                },
            )

        try:
            batch_code = await generate_batch_code(self.session)
            batch = AssignmentBatch(
                batch_code=batch_code,
                organization_id=org_id,
                name=payload.name or batch_code,
                description=payload.description,
                checklist_template_id=template_snap.template_id,
                checklist_template_version_id=template_snap.version_id,
                checklist_template_code_snapshot=template_snap.template_code,
                checklist_template_name_snapshot=template_snap.template_name,
                checklist_version_number_snapshot=template_snap.version_number,
                assignee_type=payload.assignee_type.value,
                assignee_user_id=payload.assignee_user_id,
                assignee_team_id=payload.assignee_team_id,
                assignee_name_snapshot=core_val.assignee_display_name,
                effective_start_date=payload.effective_start_date,
                first_due_mode=payload.first_due_mode.value,
                status=BatchStatus.DRAFT.value,
                created_by_user_id=actor_id,
                updated_by_user_id=actor_id,
            )
            await self.repo.create_batch(batch)
            await self._replace_batch_checklist_sources(
                batch=batch,
                used_snapshots=used_snapshots,
                clear_existing=False,
            )

            resolved_rules = _resolve_checkpoint_rules(payload.checkpoint_rules)
            await self._create_batch_checkpoint_rules(
                batch=batch,
                resolved_rules=resolved_rules,
                cp_by_id=cp_by_id,
                cp_source_by_id=cp_source_by_id,
                actor_id=actor_id,
            )
            for asset_id in payload.asset_ids:
                await self._create_asset_schedule_and_link(
                    batch=batch,
                    asset_id=asset_id,
                    resolved_rules=resolved_rules,
                    cp_by_id=cp_by_id,
                    cp_source_by_id=cp_source_by_id,
                    core_asset=assets_by_id.get(asset_id),
                    org_tz=org_tz,
                    actor_id=actor_id,
                )

            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise

        loaded = await self.repo.get_batch_by_id(org_id, batch.id, with_children=True)
        if loaded is None:
            raise AssignmentBatchNotFoundError("Created assignment batch not found.")

        logger.info(
            "PM assignment batch created",
            batch_id=str(loaded.id),
            batch_code=loaded.batch_code,
            organization_id=str(org_id),
            asset_count=len(payload.asset_ids),
            checkpoint_rule_count=len(payload.checkpoint_rules),
        )
        return _serialize_batch_detail(loaded)

    async def _create_batch_checkpoint_rules(
        self,
        *,
        batch: AssignmentBatch,
        resolved_rules: list[tuple[CheckpointRuleConfigInput, str, str, str]],
        cp_by_id: dict[UUID, CoreCheckpointSnapshot],
        cp_source_by_id: dict[UUID, CoreTemplateVersionSnapshot],
        actor_id: UUID,
    ) -> None:
        """Persist the authoritative batch-level common checkpoint rules."""
        for order_idx, (rule_input, photo_pol, video_pol, doc_pol) in enumerate(
            resolved_rules, start=1
        ):
            cp_snap = cp_by_id[rule_input.template_checkpoint_id]
            src_snap = cp_source_by_id[rule_input.template_checkpoint_id]
            batch_rule = AssignmentBatchCheckpointRule(
                assignment_batch_id=batch.id,
                organization_id=batch.organization_id,
                checklist_template_id=src_snap.template_id,
                checklist_template_version_id=src_snap.version_id,
                checklist_template_code_snapshot=src_snap.template_code,
                checklist_template_name_snapshot=src_snap.template_name,
                checklist_version_number_snapshot=src_snap.version_number,
                template_group_id=cp_snap.template_group_id,
                template_checkpoint_id=cp_snap.template_checkpoint_id,
                checkpoint_code_snapshot=cp_snap.code,
                group_name_snapshot=cp_snap.group_name_snapshot,
                prompt_snapshot=cp_snap.prompt_snapshot,
                response_type_snapshot=cp_snap.response_type,
                is_required_snapshot=(
                    rule_input.is_required_snapshot
                    if rule_input.is_required_snapshot is not None
                    else cp_snap.is_required
                ),
                instructions_snapshot=cp_snap.instructions,
                unit_snapshot=cp_snap.unit,
                expected_value_snapshot=cp_snap.expected_value,
                display_order=order_idx,
                frequency_type=rule_input.frequency_type.value,
                interval_value=rule_input.interval_value,
                interval_unit=rule_input.interval_unit.value,
                photo_evidence_policy=photo_pol,
                video_evidence_policy=video_pol,
                document_evidence_policy=doc_pol,
                created_by_user_id=actor_id,
                updated_by_user_id=actor_id,
            )
            await self.repo.create_batch_checkpoint_rule(batch_rule)

    async def _create_schedule_checkpoint_rules(
        self,
        *,
        schedule: PmSchedule,
        batch: AssignmentBatch,
        resolved_rules: list[tuple[CheckpointRuleConfigInput, str, str, str]],
        cp_by_id: dict[UUID, CoreCheckpointSnapshot],
        cp_source_by_id: dict[UUID, CoreTemplateVersionSnapshot],
        actor_id: UUID,
    ) -> None:
        """Instantiate independent ScheduleCheckpointRule copies for one asset schedule."""
        for order_idx, (rule_input, photo_pol, video_pol, doc_pol) in enumerate(
            resolved_rules, start=1
        ):
            cp_snap = cp_by_id[rule_input.template_checkpoint_id]
            src_snap = cp_source_by_id[rule_input.template_checkpoint_id]
            rule = ScheduleCheckpointRule(
                pm_schedule_id=schedule.id,
                organization_id=batch.organization_id,
                checklist_template_id=src_snap.template_id,
                checklist_template_version_id=src_snap.version_id,
                checklist_template_code_snapshot=src_snap.template_code,
                checklist_template_name_snapshot=src_snap.template_name,
                checklist_version_number_snapshot=src_snap.version_number,
                template_group_id=cp_snap.template_group_id,
                template_checkpoint_id=cp_snap.template_checkpoint_id,
                checkpoint_code_snapshot=cp_snap.code,
                group_name_snapshot=cp_snap.group_name_snapshot,
                prompt_snapshot=cp_snap.prompt_snapshot,
                response_type_snapshot=cp_snap.response_type,
                is_required_snapshot=(
                    rule_input.is_required_snapshot
                    if rule_input.is_required_snapshot is not None
                    else cp_snap.is_required
                ),
                instructions_snapshot=cp_snap.instructions,
                unit_snapshot=cp_snap.unit,
                expected_value_snapshot=cp_snap.expected_value,
                display_order=order_idx,
                frequency_type=rule_input.frequency_type.value,
                interval_value=rule_input.interval_value,
                interval_unit=rule_input.interval_unit.value,
                photo_evidence_policy=photo_pol,
                video_evidence_policy=video_pol,
                document_evidence_policy=doc_pol,
                is_active=True,
                created_by_user_id=actor_id,
                updated_by_user_id=actor_id,
            )
            await self.repo.create_checkpoint_rule(rule)

    async def _create_asset_schedule_and_link(
        self,
        *,
        batch: AssignmentBatch,
        asset_id: UUID,
        resolved_rules: list[tuple[CheckpointRuleConfigInput, str, str, str]],
        cp_by_id: dict[UUID, CoreCheckpointSnapshot],
        cp_source_by_id: dict[UUID, CoreTemplateVersionSnapshot],
        core_asset: CoreAssetValidation | None,
        org_tz: str,
        actor_id: UUID,
    ) -> None:
        is_eligible = bool(core_asset and core_asset.eligible)
        resolved_tz = _validate_iana_tz(
            core_asset.resolved_timezone if core_asset else None,
            org_tz,
        )
        tz_source = (
            core_asset.timezone_source
            if (core_asset and core_asset.timezone_source)
            else TimezoneSource.ORGANIZATION_FALLBACK.value
        )

        schedule_code = await generate_schedule_code(self.session)
        schedule = PmSchedule(
            schedule_code=schedule_code,
            organization_id=batch.organization_id,
            assignment_batch_id=batch.id,
            asset_id=asset_id,
            asset_code_snapshot=core_asset.asset_code if core_asset else None,
            asset_name_snapshot=core_asset.asset_name if core_asset else None,
            location_id_snapshot=core_asset.location_id if core_asset else None,
            checklist_template_id=batch.checklist_template_id,
            checklist_template_version_id=batch.checklist_template_version_id,
            checklist_template_code_snapshot=batch.checklist_template_code_snapshot,
            checklist_template_name_snapshot=batch.checklist_template_name_snapshot,
            checklist_version_number_snapshot=batch.checklist_version_number_snapshot,
            assignee_type=batch.assignee_type,
            assignee_user_id=batch.assignee_user_id,
            assignee_team_id=batch.assignee_team_id,
            assignee_name_snapshot=batch.assignee_name_snapshot,
            effective_start_date=batch.effective_start_date,
            first_due_mode=batch.first_due_mode,
            timezone=resolved_tz,
            timezone_source=tz_source,
            status=ScheduleStatus.DRAFT.value,
            created_by_user_id=actor_id,
            updated_by_user_id=actor_id,
        )
        await self.repo.create_schedule(schedule)

        await self._create_schedule_checkpoint_rules(
            schedule=schedule,
            batch=batch,
            resolved_rules=resolved_rules,
            cp_by_id=cp_by_id,
            cp_source_by_id=cp_source_by_id,
            actor_id=actor_id,
        )

        val_error = None
        if not is_eligible:
            if core_asset is not None:
                val_error = f"{core_asset.error_code}: {core_asset.error_message}"
            else:
                val_error = "ASSET_NOT_FOUND: Asset was not returned by Core validation."

        batch_asset = AssignmentBatchAsset(
            assignment_batch_id=batch.id,
            organization_id=batch.organization_id,
            asset_id=asset_id,
            asset_code_snapshot=core_asset.asset_code if core_asset else None,
            asset_name_snapshot=core_asset.asset_name if core_asset else None,
            validation_status=(
                BatchAssetValidationStatus.VALID.value
                if is_eligible
                else BatchAssetValidationStatus.INVALID.value
            ),
            activation_status=BatchAssetActivationStatus.PENDING.value,
            validation_error=val_error,
            pm_schedule_id=schedule.id,
        )
        await self.repo.create_batch_asset(batch_asset)

    # ── Update Draft Assignment Batch ─────────────────────────────────────────

    async def update_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        batch_id: UUID,
        payload: AssignmentBatchUpdateRequest,
    ) -> AssignmentBatchDetailOut:
        """Atomically update a DRAFT batch and sync common rules across all child schedules."""
        resolved_version_ids = payload.resolved_version_ids()
        core_val = await self.core_client.validate_assignment(
            user_authorization=user_authorization,
            required_permission="pm.assignments.create",
            checklist_template_version_id=resolved_version_ids[0],
            checklist_template_version_ids=resolved_version_ids,
            assignee_type=payload.assignee_type.value,
            assignee_user_id=payload.assignee_user_id,
            assignee_team_id=payload.assignee_team_id,
            asset_ids=payload.asset_ids,
        )
        auth = core_val.auth
        assert auth.user_id is not None and auth.organization_id is not None
        org_id = auth.organization_id
        actor_id = auth.user_id
        org_tz = _validate_iana_tz(auth.organization_timezone, "UTC")

        batch = await self.repo.get_batch_by_id(
            org_id,
            batch_id,
            for_update=True,
            with_children=True,
        )
        if batch is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")
        if batch.status != BatchStatus.DRAFT.value:
            raise AssignmentBatchStateError(
                f"Only DRAFT assignment batches can be edited (current status: {batch.status})."
            )

        if not core_val.template_valid or (
            core_val.template_snapshot is None and not core_val.template_snapshots
        ):
            raise AssignmentValidationError(
                core_val.template_error or "Selected checklist template version is not eligible.",
                detail={"error_code": core_val.template_error_code},
            )
        if not core_val.assignee_valid:
            raise AssignmentValidationError(
                core_val.assignee_error or "Selected primary assignee is not eligible.",
                detail={"error_code": core_val.assignee_error_code},
            )

        template_snap, used_snapshots, cp_by_id, cp_source_by_id = (
            self._resolve_multi_template_snapshots(core_val, payload.checkpoint_rules)
        )

        assets_by_id = {a.asset_id: a for a in core_val.assets}
        if not any(a.eligible for a in core_val.assets):
            error_codes = {a.error_code for a in core_val.assets}
            if error_codes == {"ASSET_OUT_OF_SCOPE"}:
                raise AuthorizationError(
                    "All selected assets are outside the caller's permitted location scope."
                )
            raise AssignmentValidationError(
                "Updated assignment batch must contain at least one eligible asset."
            )

        try:
            # 1. Update parent metadata
            now_utc = datetime.now(timezone.utc)
            batch.name = payload.name or batch.batch_code
            batch.description = payload.description
            batch.checklist_template_id = template_snap.template_id
            batch.checklist_template_version_id = template_snap.version_id
            batch.checklist_template_code_snapshot = template_snap.template_code
            batch.checklist_template_name_snapshot = template_snap.template_name
            batch.checklist_version_number_snapshot = template_snap.version_number
            batch.assignee_type = payload.assignee_type.value
            batch.assignee_user_id = payload.assignee_user_id
            batch.assignee_team_id = payload.assignee_team_id
            batch.assignee_name_snapshot = core_val.assignee_display_name
            batch.effective_start_date = payload.effective_start_date
            if "first_due_mode" in payload.model_fields_set:
                batch.first_due_mode = payload.first_due_mode.value
            batch.updated_by_user_id = actor_id
            batch.updated_at = now_utc

            # 2. Resolve evidence policies (preserving existing policies on omitted fields)
            #    and replace authoritative batch-level checkpoint rules
            existing_rules_by_cp = {
                r.template_checkpoint_id: r for r in batch.checkpoint_rules
            }
            resolved_rules = _resolve_checkpoint_rules(
                payload.checkpoint_rules,
                existing_by_cp=existing_rules_by_cp,
            )

            for existing_batch_rule in list(batch.checkpoint_rules):
                await self.session.delete(existing_batch_rule)
            batch.checkpoint_rules.clear()
            await self.session.flush()

            await self._replace_batch_checklist_sources(
                batch=batch,
                used_snapshots=used_snapshots,
            )

            await self._create_batch_checkpoint_rules(
                batch=batch,
                resolved_rules=resolved_rules,
                cp_by_id=cp_by_id,
                cp_source_by_id=cp_source_by_id,
                actor_id=actor_id,
            )

            # 3. Synchronize child asset schedules & links atomically
            desired_asset_ids = set(payload.asset_ids)
            existing_links_by_asset = {ba.asset_id: ba for ba in list(batch.batch_assets)}
            existing_schedules_by_asset = {s.asset_id: s for s in list(batch.schedules)}

            # Remove deselected assets and their draft schedules
            for old_asset_id, ba in list(existing_links_by_asset.items()):
                if old_asset_id not in desired_asset_ids:
                    await self.session.delete(ba)
                    batch.batch_assets.remove(ba)
            for old_asset_id, sched in list(existing_schedules_by_asset.items()):
                if old_asset_id not in desired_asset_ids:
                    await self.session.delete(sched)
                    batch.schedules.remove(sched)
            await self.session.flush()

            # Update kept assets and create newly added assets
            for asset_id in payload.asset_ids:
                core_asset = assets_by_id.get(asset_id)
                existing_sched = existing_schedules_by_asset.get(asset_id)
                existing_link = existing_links_by_asset.get(asset_id)

                if existing_sched is not None and existing_link is not None:
                    is_eligible = bool(core_asset and core_asset.eligible)
                    resolved_tz = _validate_iana_tz(
                        core_asset.resolved_timezone if core_asset else None,
                        org_tz,
                    )
                    tz_source = (
                        core_asset.timezone_source
                        if (core_asset and core_asset.timezone_source)
                        else TimezoneSource.ORGANIZATION_FALLBACK.value
                    )

                    existing_sched.asset_code_snapshot = (
                        core_asset.asset_code if core_asset else existing_sched.asset_code_snapshot
                    )
                    existing_sched.asset_name_snapshot = (
                        core_asset.asset_name if core_asset else existing_sched.asset_name_snapshot
                    )
                    if core_asset is not None and core_asset.location_id is not None:
                        existing_sched.location_id_snapshot = core_asset.location_id
                    existing_sched.checklist_template_id = batch.checklist_template_id
                    existing_sched.checklist_template_version_id = (
                        batch.checklist_template_version_id
                    )
                    existing_sched.checklist_template_code_snapshot = (
                        batch.checklist_template_code_snapshot
                    )
                    existing_sched.checklist_template_name_snapshot = (
                        batch.checklist_template_name_snapshot
                    )
                    existing_sched.checklist_version_number_snapshot = (
                        batch.checklist_version_number_snapshot
                    )
                    existing_sched.assignee_type = batch.assignee_type
                    existing_sched.assignee_user_id = batch.assignee_user_id
                    existing_sched.assignee_team_id = batch.assignee_team_id
                    existing_sched.assignee_name_snapshot = batch.assignee_name_snapshot
                    existing_sched.effective_start_date = batch.effective_start_date
                    existing_sched.first_due_mode = batch.first_due_mode
                    existing_sched.timezone = resolved_tz
                    existing_sched.timezone_source = tz_source
                    existing_sched.updated_by_user_id = actor_id
                    existing_sched.updated_at = now_utc

                    for old_rule in list(existing_sched.checkpoint_rules):
                        await self.session.delete(old_rule)
                    existing_sched.checkpoint_rules.clear()
                    await self.session.flush()

                    await self._create_schedule_checkpoint_rules(
                        schedule=existing_sched,
                        batch=batch,
                        resolved_rules=resolved_rules,
                        cp_by_id=cp_by_id,
                        cp_source_by_id=cp_source_by_id,
                        actor_id=actor_id,
                    )

                    val_error = None
                    if not is_eligible:
                        if core_asset is not None:
                            val_error = f"{core_asset.error_code}: {core_asset.error_message}"
                        else:
                            val_error = (
                                "ASSET_NOT_FOUND: Asset was not returned by Core validation."
                            )
                    existing_link.asset_code_snapshot = (
                        core_asset.asset_code if core_asset else existing_link.asset_code_snapshot
                    )
                    existing_link.asset_name_snapshot = (
                        core_asset.asset_name if core_asset else existing_link.asset_name_snapshot
                    )
                    existing_link.validation_status = (
                        BatchAssetValidationStatus.VALID.value
                        if is_eligible
                        else BatchAssetValidationStatus.INVALID.value
                    )
                    existing_link.validation_error = val_error
                    existing_link.updated_at = now_utc
                else:
                    if existing_link is not None:
                        await self.session.delete(existing_link)
                        batch.batch_assets.remove(existing_link)
                    if existing_sched is not None:
                        await self.session.delete(existing_sched)
                        batch.schedules.remove(existing_sched)
                    await self.session.flush()
                    await self._create_asset_schedule_and_link(
                        batch=batch,
                        asset_id=asset_id,
                        resolved_rules=resolved_rules,
                        cp_by_id=cp_by_id,
                        cp_source_by_id=cp_source_by_id,
                        core_asset=core_asset,
                        org_tz=org_tz,
                        actor_id=actor_id,
                    )

            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise

        loaded = await self.repo.get_batch_by_id(org_id, batch.id, with_children=True)
        if loaded is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")
        return _serialize_batch_detail(loaded)

    # ── Validate Assignment Batch (Live Core Revalidation) ────────────────────

    def _evaluate_batch_against_core(
        self,
        *,
        batch: AssignmentBatch,
        core_assets_by_id: dict[UUID, CoreAssetValidation],
        template_cp_ids: set[UUID],
        template_valid: bool,
        template_error: str | None,
        assignee_valid: bool,
        assignee_error: str | None,
    ) -> tuple[
        list[AssetValidationReportOut],
        dict[UUID, tuple[bool, list[str], CoreAssetValidation | None]],
        list[UUID],
        list[dict[str, object]],
    ]:
        schedules_by_asset = {s.asset_id: s for s in batch.schedules}
        expected_batch_rules: dict[UUID, RuleSignature] = {
            r.template_checkpoint_id: _rule_signature(r) for r in batch.checkpoint_rules
        }
        reports: list[AssetValidationReportOut] = []
        decisions: dict[UUID, tuple[bool, list[str], CoreAssetValidation | None]] = {}
        inconsistent_asset_ids: list[UUID] = []
        inconsistent_details: list[dict[str, object]] = []

        for ba in batch.batch_assets:
            core_asset = core_assets_by_id.get(ba.asset_id)
            sched = schedules_by_asset.get(ba.asset_id)
            blocking_reasons: list[str] = []
            asset_inconsistent = False

            if not template_valid:
                blocking_reasons.append(template_error or "Template version is not eligible.")
            if not assignee_valid:
                blocking_reasons.append(assignee_error or "Primary assignee is not eligible.")

            if core_asset is None:
                blocking_reasons.append("ASSET_NOT_FOUND: Asset was not found in organization.")
            elif not core_asset.eligible:
                blocking_reasons.append(
                    f"{core_asset.error_code}: {core_asset.error_message}"
                )

            cp_validations: list[CheckpointRuleValidationOut] = []
            rules = sorted(sched.checkpoint_rules, key=lambda r: r.display_order) if sched else []
            if not expected_batch_rules:
                blocking_reasons.append(
                    "Assignment batch has zero configured common checkpoint rules."
                )
                asset_inconsistent = True
                inconsistent_details.append(
                    {
                        "asset_id": str(ba.asset_id),
                        "reason": "BATCH_HAS_NO_CHECKPOINT_RULES",
                    }
                )
            elif not rules:
                blocking_reasons.append("Asset schedule has zero configured checkpoint rules.")
                asset_inconsistent = True
                inconsistent_details.append(
                    {
                        "asset_id": str(ba.asset_id),
                        "reason": "SCHEDULE_HAS_NO_CHECKPOINT_RULES",
                    }
                )
            else:
                actual_rules: dict[UUID, RuleSignature] = {
                    r.template_checkpoint_id: _rule_signature(r)
                    for r in rules
                    if r.is_active
                }
                if len(rules) != len(expected_batch_rules) or actual_rules != expected_batch_rules:
                    blocking_reasons.append(
                        "Asset schedule checkpoint rules diverge from the authoritative "
                        "Assignment Batch common checkpoint configuration."
                    )
                    asset_inconsistent = True
                    missing_cp_ids = sorted(
                        str(cid) for cid in (expected_batch_rules.keys() - actual_rules.keys())
                    )
                    if missing_cp_ids:
                        inconsistent_details.append(
                            {
                                "asset_id": str(ba.asset_id),
                                "missing_checkpoint_ids": missing_cp_ids,
                                "reason": "MISSING_OR_INACTIVE_SCHEDULE_RULES",
                            }
                        )

            for rule in rules:
                rule_error: str | None = None
                if template_valid and rule.template_checkpoint_id not in template_cp_ids:
                    rule_error = "Checkpoint is not present in the published template version."
                elif rule.frequency_type != FrequencyType.TIME_BASED.value:
                    rule_error = f"Unsupported frequency_type '{rule.frequency_type}'."
                elif not (1 <= rule.interval_value <= 9999):
                    rule_error = (
                        f"interval_value {rule.interval_value} out of allowed range 1..9999."
                    )
                elif rule.interval_unit not in VALID_INTERVAL_UNITS:
                    rule_error = f"Unsupported interval_unit '{rule.interval_unit}'."
                elif rule.photo_evidence_policy not in VALID_EVIDENCE_POLICIES:
                    rule_error = (
                        f"Unsupported photo_evidence_policy '{rule.photo_evidence_policy}'."
                    )
                elif rule.video_evidence_policy not in VALID_EVIDENCE_POLICIES:
                    rule_error = (
                        f"Unsupported video_evidence_policy '{rule.video_evidence_policy}'."
                    )
                elif rule.document_evidence_policy not in VALID_EVIDENCE_POLICIES:
                    rule_error = (
                        f"Unsupported document_evidence_policy '{rule.document_evidence_policy}'."
                    )

                if expected_batch_rules:
                    expected_tuple = expected_batch_rules.get(rule.template_checkpoint_id)
                    if expected_tuple is None:
                        if rule_error is None:
                            rule_error = (
                                "Checkpoint rule is not present in the authoritative batch "
                                "common checkpoint configuration."
                            )
                        asset_inconsistent = True
                        inconsistent_details.append(
                            {
                                "asset_id": str(ba.asset_id),
                                "template_checkpoint_id": str(rule.template_checkpoint_id),
                                "checkpoint_code": rule.checkpoint_code_snapshot,
                                "reason": "UNEXPECTED_SCHEDULE_RULE",
                            }
                        )
                    else:
                        actual_tuple = _rule_signature(rule)
                        mismatched_fields = [
                            fname
                            for fname, exp_val, act_val in zip(
                                RULE_SIGNATURE_FIELD_NAMES,
                                expected_tuple,
                                actual_tuple,
                                strict=True,
                            )
                            if exp_val != act_val
                        ]
                        if not rule.is_active:
                            mismatched_fields.append("is_active")
                        if mismatched_fields:
                            asset_inconsistent = True
                            fields_csv = ", ".join(mismatched_fields)
                            if rule_error is None:
                                rule_error = (
                                    f"Checkpoint rule fields ({fields_csv}) differ from the "
                                    "authoritative batch common checkpoint configuration."
                                )
                            inconsistent_details.append(
                                {
                                    "asset_id": str(ba.asset_id),
                                    "template_checkpoint_id": str(rule.template_checkpoint_id),
                                    "checkpoint_code": rule.checkpoint_code_snapshot,
                                    "mismatched_fields": mismatched_fields,
                                }
                            )

                if rule_error:
                    blocking_reasons.append(
                        f"Checkpoint {rule.checkpoint_code_snapshot}: {rule_error}"
                    )

                cp_validations.append(
                    CheckpointRuleValidationOut(
                        template_checkpoint_id=rule.template_checkpoint_id,
                        checkpoint_code=rule.checkpoint_code_snapshot,
                        valid=rule_error is None,
                        is_required_snapshot=rule.is_required_snapshot,
                        frequency_type=rule.frequency_type,
                        interval_value=rule.interval_value,
                        interval_unit=rule.interval_unit,
                        photo_evidence_policy=rule.photo_evidence_policy,
                        video_evidence_policy=rule.video_evidence_policy,
                        document_evidence_policy=rule.document_evidence_policy,
                        error=rule_error,
                    )
                )

            if asset_inconsistent:
                inconsistent_asset_ids.append(ba.asset_id)

            is_valid = len(blocking_reasons) == 0
            decisions[ba.asset_id] = (is_valid, blocking_reasons, core_asset)
            reports.append(
                AssetValidationReportOut(
                    asset_id=ba.asset_id,
                    asset_code=core_asset.asset_code if core_asset else ba.asset_code_snapshot,
                    asset_name=core_asset.asset_name if core_asset else ba.asset_name_snapshot,
                    eligible=is_valid,
                    validation_status=(
                        BatchAssetValidationStatus.VALID
                        if is_valid
                        else BatchAssetValidationStatus.INVALID
                    ),
                    resolved_timezone=core_asset.resolved_timezone if core_asset else None,
                    timezone_source=(
                        TimezoneSource(core_asset.timezone_source)
                        if (core_asset and core_asset.timezone_source)
                        else None
                    ),
                    selected_checkpoint_count=len(rules),
                    checkpoint_validations=cp_validations,
                    blocking_reasons=blocking_reasons,
                )
            )
        return reports, decisions, inconsistent_asset_ids, inconsistent_details

    async def validate_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        batch_id: UUID,
    ) -> AssignmentBatchValidationResponse:
        """Revalidate all Core references and checkpoint rules and persist per-asset results."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.assignments.activate",
        )
        assert auth.organization_id is not None and auth.user_id is not None
        org_id = auth.organization_id

        batch = await self.repo.get_batch_by_id(org_id, batch_id, with_children=True)
        if batch is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        source_version_ids = self._batch_source_version_ids(batch)
        core_val = await self.core_client.validate_assignment(
            user_authorization=user_authorization,
            required_permission="pm.assignments.activate",
            checklist_template_version_id=source_version_ids[0],
            checklist_template_version_ids=source_version_ids,
            assignee_type=batch.assignee_type,
            assignee_user_id=batch.assignee_user_id,
            assignee_team_id=batch.assignee_team_id,
            asset_ids=[ba.asset_id for ba in batch.batch_assets],
        )

        all_snapshots = list(core_val.template_snapshots)
        if not all_snapshots and core_val.template_snapshot is not None:
            all_snapshots = [core_val.template_snapshot]
        template_cp_ids = {
            cp.template_checkpoint_id
            for snap in all_snapshots
            for cp in snap.checkpoints
        }
        core_assets_by_id = {a.asset_id: a for a in core_val.assets}

        reports, decisions, inconsistent_asset_ids, _ = self._evaluate_batch_against_core(
            batch=batch,
            core_assets_by_id=core_assets_by_id,
            template_cp_ids=template_cp_ids,
            template_valid=core_val.template_valid,
            template_error=core_val.template_error,
            assignee_valid=core_val.assignee_valid,
            assignee_error=core_val.assignee_error,
        )

        now_utc = datetime.now(timezone.utc)
        for ba in batch.batch_assets:
            is_valid, reasons, core_asset = decisions[ba.asset_id]
            ba.validation_status = (
                BatchAssetValidationStatus.VALID.value
                if is_valid
                else BatchAssetValidationStatus.INVALID.value
            )
            ba.validation_error = "; ".join(reasons) if reasons else None
            if core_asset is not None:
                ba.asset_code_snapshot = core_asset.asset_code or ba.asset_code_snapshot
                ba.asset_name_snapshot = core_asset.asset_name or ba.asset_name_snapshot
            ba.updated_at = now_utc

        await self.session.commit()

        has_rule_inconsistency = len(inconsistent_asset_ids) > 0 or len(batch.checkpoint_rules) == 0
        valid_count = sum(1 for r in reports if r.eligible)
        invalid_count = len(reports) - valid_count
        return AssignmentBatchValidationResponse(
            batch_id=batch.id,
            batch_code=batch.batch_code,
            can_activate_all=(
                core_val.template_valid
                and core_val.assignee_valid
                and not has_rule_inconsistency
                and valid_count > 0
                and invalid_count == 0
            ),
            can_partially_activate=(
                core_val.template_valid
                and core_val.assignee_valid
                and not has_rule_inconsistency
                and valid_count > 0
            ),
            template_valid=core_val.template_valid,
            template_error=core_val.template_error,
            multi_checklist_compatible=True,
            compatibility_error=None,
            assignee_valid=core_val.assignee_valid,
            assignee_error=core_val.assignee_error,
            valid_asset_count=valid_count,
            invalid_asset_count=invalid_count,
            assets=reports,
        )

    # ── Activate Assignment Batch (Idempotent, All-or-Nothing / Explicit Partial) ─

    async def activate_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        batch_id: UUID,
        payload: ActivateAssignmentBatchRequest,
    ) -> AssignmentBatchDetailOut:
        """Revalidate against Core and activate atomically (with row-level lock)."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.assignments.activate",
        )
        assert auth.organization_id is not None and auth.user_id is not None
        org_id = auth.organization_id
        actor_id = auth.user_id
        org_tz = _validate_iana_tz(auth.organization_timezone, "UTC")

        batch = await self.repo.get_batch_by_id(
            org_id,
            batch_id,
            for_update=True,
            with_children=True,
        )
        if batch is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        # Idempotent retry on already-activated batch -> return current state without duplicating
        if batch.status in (BatchStatus.ACTIVE.value, BatchStatus.PARTIALLY_ACTIVE.value):
            return _serialize_batch_detail(batch)

        if batch.status != BatchStatus.DRAFT.value:
            raise AssignmentBatchStateError(
                f"Cannot activate assignment batch from status '{batch.status}'."
            )

        source_version_ids = self._batch_source_version_ids(batch)

        # Fresh live revalidation against Core at activation time
        core_val = await self.core_client.validate_assignment(
            user_authorization=user_authorization,
            required_permission="pm.assignments.activate",
            checklist_template_version_id=source_version_ids[0],
            checklist_template_version_ids=source_version_ids,
            assignee_type=batch.assignee_type,
            assignee_user_id=batch.assignee_user_id,
            assignee_team_id=batch.assignee_team_id,
            asset_ids=[ba.asset_id for ba in batch.batch_assets],
        )

        if not core_val.template_valid or (
            core_val.template_snapshot is None and not core_val.template_snapshots
        ):
            raise AssignmentValidationError(
                core_val.template_error or "Template version is no longer eligible for activation.",
                detail={"error_code": core_val.template_error_code},
            )
        if not core_val.assignee_valid:
            raise AssignmentValidationError(
                core_val.assignee_error or "Primary assignee is no longer eligible for activation.",
                detail={"error_code": core_val.assignee_error_code},
            )

        all_snapshots = list(core_val.template_snapshots)
        if not all_snapshots and core_val.template_snapshot is not None:
            all_snapshots = [core_val.template_snapshot]
        template_cp_ids = {
            cp.template_checkpoint_id
            for snap in all_snapshots
            for cp in snap.checkpoints
        }
        core_assets_by_id = {a.asset_id: a for a in core_val.assets}
        reports, decisions, inconsistent_asset_ids, inconsistent_details = (
            self._evaluate_batch_against_core(
                batch=batch,
                core_assets_by_id=core_assets_by_id,
                template_cp_ids=template_cp_ids,
                template_valid=True,
                template_error=None,
                assignee_valid=True,
                assignee_error=None,
            )
        )

        valid_count = sum(1 for r in reports if r.eligible)
        invalid_count = len(reports) - valid_count
        now_utc = datetime.now(timezone.utc)

        # Always persist refreshed validation findings on child asset links
        for ba in batch.batch_assets:
            is_valid, reasons, core_asset = decisions[ba.asset_id]
            ba.validation_status = (
                BatchAssetValidationStatus.VALID.value
                if is_valid
                else BatchAssetValidationStatus.INVALID.value
            )
            ba.validation_error = "; ".join(reasons) if reasons else None
            if core_asset is not None:
                ba.asset_code_snapshot = core_asset.asset_code or ba.asset_code_snapshot
                ba.asset_name_snapshot = core_asset.asset_name or ba.asset_name_snapshot
            ba.updated_at = now_utc

        # Strictly block activation if any child schedule diverges from batch common rules
        if len(batch.checkpoint_rules) == 0 or inconsistent_asset_ids:
            await self.session.commit()
            raise AssignmentRuleInconsistencyError(
                "Activation blocked because one or more asset schedules do not match the "
                "authoritative Assignment Batch common checkpoint configuration.",
                detail={
                    "inconsistent_asset_ids": [str(aid) for aid in inconsistent_asset_ids],
                    "inconsistencies": inconsistent_details,
                    "batch_checkpoint_rule_count": len(batch.checkpoint_rules),
                },
            )

        if invalid_count > 0 and not payload.allow_partial_activation:
            await self.session.commit()
            raise AssignmentActivationBlockedError(
                "All-or-nothing activation blocked because one or more assets failed validation. "
                "Fix invalid assets or explicitly set allow_partial_activation=true.",
                detail={
                    "valid_asset_count": valid_count,
                    "invalid_asset_count": invalid_count,
                    "invalid_assets": [
                        {
                            "asset_id": str(r.asset_id),
                            "blocking_reasons": r.blocking_reasons,
                        }
                        for r in reports
                        if not r.eligible
                    ],
                },
            )

        if valid_count == 0:
            await self.session.commit()
            raise AssignmentActivationBlockedError(
                "Cannot activate assignment batch because zero assets passed validation."
            )

        schedules_by_asset = {s.asset_id: s for s in batch.schedules}
        for ba in batch.batch_assets:
            is_valid, _, core_asset = decisions[ba.asset_id]
            sched = schedules_by_asset.get(ba.asset_id)
            if is_valid:
                ba.activation_status = BatchAssetActivationStatus.ACTIVE.value
                if sched is not None:
                    sched.status = ScheduleStatus.ACTIVE.value
                    sched.activated_at = now_utc
                    sched.updated_by_user_id = actor_id
                    sched.updated_at = now_utc
                    sched.assignee_name_snapshot = (
                        core_val.assignee_display_name or sched.assignee_name_snapshot
                    )
                    if core_asset is not None:
                        sched.asset_code_snapshot = (
                            core_asset.asset_code or sched.asset_code_snapshot
                        )
                        sched.asset_name_snapshot = (
                            core_asset.asset_name or sched.asset_name_snapshot
                        )
                        if core_asset.location_id is not None:
                            sched.location_id_snapshot = core_asset.location_id
                        sched.timezone = _validate_iana_tz(core_asset.resolved_timezone, org_tz)
                        if core_asset.timezone_source:
                            sched.timezone_source = core_asset.timezone_source

                    # Initialize Phase 3 recurrence baselines per enabled rule (DG-1)
                    sched.first_due_mode = batch.first_due_mode
                    min_next_due: datetime | None = None
                    for rule in sched.checkpoint_rules:
                        if not rule.is_active:
                            continue
                        first_due_utc = compute_first_due_at(
                            effective_start_date=sched.effective_start_date,
                            activated_at_utc=now_utc,
                            first_due_mode=sched.first_due_mode,
                            interval_value=rule.interval_value,
                            interval_unit=rule.interval_unit,
                            tz_name=sched.timezone,
                        )
                        rule.first_due_at = first_due_utc
                        rule.next_due_at = first_due_utc
                        rule.last_completed_at = None
                        if min_next_due is None or first_due_utc < min_next_due:
                            min_next_due = first_due_utc
                    sched.next_evaluation_due_at = min_next_due
            else:
                ba.activation_status = BatchAssetActivationStatus.REJECTED.value
                if sched is not None:
                    sched.status = ScheduleStatus.REJECTED.value
                    sched.updated_by_user_id = actor_id
                    sched.updated_at = now_utc

        batch.status = (
            BatchStatus.ACTIVE.value
            if invalid_count == 0
            else BatchStatus.PARTIALLY_ACTIVE.value
        )
        batch.activated_at = now_utc
        batch.activated_by_user_id = actor_id
        batch.assignee_name_snapshot = (
            core_val.assignee_display_name or batch.assignee_name_snapshot
        )
        batch.updated_by_user_id = actor_id
        batch.updated_at = now_utc

        recipient_ids: list[str] = []
        try:
            recipients_res = await self.core_client.resolve_notification_recipients(
                organization_id=org_id,
                assignee_type=batch.assignee_type,
                assignee_user_id=batch.assignee_user_id,
                assignee_team_id=batch.assignee_team_id,
                exclude_user_id=actor_id,
            )
            recipient_ids = [str(uid) for uid in recipients_res.recipient_user_ids]
        except Exception as exc:
            logger.warning(
                "Failed to resolve PM assignment notification recipients",
                batch_id=str(batch.id),
                error=type(exc).__name__,
            )

        if recipient_ids and valid_count > 0:
            from app.modules.preventive_maintenance.models.occurrence import PmOutboxEvent

            active_asset_names = [
                ba.asset_name_snapshot or str(ba.asset_id)
                for ba in batch.batch_assets
                if ba.activation_status == BatchAssetActivationStatus.ACTIVE.value
            ]
            enabled_cp_count = len(batch.checkpoint_rules)
            self.session.add(
                PmOutboxEvent(
                    organization_id=org_id,
                    event_type="pm.assignment.activated.v1",
                    event_version=1,
                    aggregate_type="pm_assignment_batch",
                    aggregate_id=str(batch.id),
                    idempotency_key=f"pm.assignment.activated.v1:{batch.id}:{now_utc.isoformat()}",
                    payload={
                        "organization_id": str(org_id),
                        "batch_id": str(batch.id),
                        "batch_code": batch.batch_code,
                        "batch_name": batch.name,
                        "actor_user_id": str(actor_id),
                        "actor_name": auth.user_full_name or "Planner",
                        "assignee_type": batch.assignee_type,
                        "assignee_user_id": (
                            str(batch.assignee_user_id) if batch.assignee_user_id else None
                        ),
                        "assignee_team_id": (
                            str(batch.assignee_team_id) if batch.assignee_team_id else None
                        ),
                        "assignee_name": batch.assignee_name_snapshot,
                        "asset_count": len(active_asset_names),
                        "asset_names": active_asset_names[:10],
                        "checkpoint_count": max(enabled_cp_count, 1),
                        "recipient_user_ids": recipient_ids,
                        "activated_at": now_utc.isoformat(),
                    },
                    status="PENDING",
                )
            )

        await self.session.commit()
        loaded = await self.repo.get_batch_by_id(org_id, batch.id, with_children=True)
        if loaded is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        logger.info(
            "PM assignment batch activated",
            batch_id=str(loaded.id),
            batch_code=loaded.batch_code,
            status=loaded.status,
            valid_count=valid_count,
            rejected_count=invalid_count,
        )
        return _serialize_batch_detail(loaded)

    # ── Pause Assignment Batch ────────────────────────────────────────────────

    async def pause_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        batch_id: UUID,
    ) -> AssignmentBatchDetailOut:
        """Pause an ACTIVE or PARTIALLY_ACTIVE batch and propagate PAUSED to active schedules."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.assignments.pause",
        )
        assert auth.organization_id is not None and auth.user_id is not None
        org_id = auth.organization_id
        actor_id = auth.user_id

        batch = await self.repo.get_batch_by_id(
            org_id,
            batch_id,
            for_update=True,
            with_children=True,
        )
        if batch is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        if batch.status not in (BatchStatus.ACTIVE.value, BatchStatus.PARTIALLY_ACTIVE.value):
            raise AssignmentBatchStateError(
                f"Only ACTIVE or PARTIALLY_ACTIVE batches can be paused (current: {batch.status})."
            )

        now_utc = datetime.now(timezone.utc)
        batch.status = BatchStatus.PAUSED.value
        batch.paused_at = now_utc
        batch.paused_by_user_id = actor_id
        batch.updated_by_user_id = actor_id
        batch.updated_at = now_utc

        for ba in batch.batch_assets:
            if ba.activation_status == BatchAssetActivationStatus.ACTIVE.value:
                ba.activation_status = BatchAssetActivationStatus.PAUSED.value
                ba.updated_at = now_utc
        for sched in batch.schedules:
            if sched.status == ScheduleStatus.ACTIVE.value:
                sched.status = ScheduleStatus.PAUSED.value
                sched.paused_at = now_utc
                sched.updated_by_user_id = actor_id
                sched.updated_at = now_utc

        await self.session.commit()
        loaded = await self.repo.get_batch_by_id(org_id, batch.id, with_children=True)
        if loaded is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")
        return _serialize_batch_detail(loaded)

    # ── Resume Assignment Batch with D9 Single-Overdue Catch-Up ───────────────

    async def resume_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        batch_id: UUID,
        evaluation_at: datetime | None = None,
    ) -> AssignmentBatchDetailOut:
        """Resume a PAUSED batch and apply approved D9 single-overdue catch-up atomically."""
        from sqlalchemy import select as sa_select
        from sqlalchemy.orm import selectinload

        from app.modules.preventive_maintenance.services.evaluation_service import (
            PmEvaluationService,
        )

        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.assignments.resume",
        )
        assert auth.organization_id is not None and auth.user_id is not None
        org_id = auth.organization_id
        actor_id = auth.user_id

        batch = await self.repo.get_batch_by_id(
            org_id,
            batch_id,
            for_update=True,
            with_children=True,
        )
        if batch is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        # Enforce assignee & location resource scope BEFORE mutating target batch
        if not _is_caller_assigned(
            assignee_type=batch.assignee_type,
            assignee_user_id=batch.assignee_user_id,
            assignee_team_id=batch.assignee_team_id,
            auth=auth,
        ):
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        scoped_set = (
            set(auth.accessible_asset_ids) if auth.accessible_asset_ids is not None else None
        )
        if scoped_set is not None:
            if not any(ba.asset_id in scoped_set for ba in batch.batch_assets):
                raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")
            if any(ba.asset_id not in scoped_set for ba in batch.batch_assets):
                raise AuthorizationError(
                    "Target assignment batch contains assets outside caller location scope."
                )

        # Idempotent retry on already-active batch -> return current state without catch-up burst
        if batch.status in (BatchStatus.ACTIVE.value, BatchStatus.PARTIALLY_ACTIVE.value):
            return _serialize_batch_detail(batch, scoped_asset_ids=scoped_set)

        if batch.status != BatchStatus.PAUSED.value:
            raise AssignmentBatchStateError(
                f"Only PAUSED assignment batches can be resumed (current: {batch.status})."
            )

        # Lock child schedules in deterministic ID order to serialize against evaluator workers
        locked_scheds = list(
            (
                await self.session.execute(
                    sa_select(PmSchedule)
                    .where(PmSchedule.assignment_batch_id == batch.id)
                    .order_by(PmSchedule.id.asc())
                    .with_for_update()
                    .options(selectinload(PmSchedule.checkpoint_rules))
                    .execution_options(populate_existing=True)
                )
            )
            .scalars()
            .all()
        )

        now_utc = (
            evaluation_at.astimezone(timezone.utc)
            if evaluation_at is not None
            else datetime.now(timezone.utc)
        )
        eval_service = PmEvaluationService(self.session, clock=lambda: now_utc)

        has_rejected = any(
            ba.activation_status == BatchAssetActivationStatus.REJECTED.value
            for ba in batch.batch_assets
        )
        for ba in batch.batch_assets:
            if ba.activation_status == BatchAssetActivationStatus.PAUSED.value:
                ba.activation_status = BatchAssetActivationStatus.ACTIVE.value
                ba.updated_at = now_utc

        catchup_count = 0
        for sched in locked_scheds:
            if sched.status != ScheduleStatus.PAUSED.value:
                continue
            sched.status = ScheduleStatus.ACTIVE.value
            sched.resumed_at = now_utc
            sched.updated_by_user_id = actor_id
            sched.updated_at = now_utc

            # Initialize baselines defensively if a legacy pre-0004 paused schedule lacked them
            for rule in sched.checkpoint_rules:
                if rule.is_active and rule.next_due_at is None:
                    first_due_utc = compute_first_due_at(
                        effective_start_date=sched.effective_start_date,
                        activated_at_utc=sched.activated_at or now_utc,
                        first_due_mode=sched.first_due_mode,
                        interval_value=rule.interval_value,
                        interval_unit=rule.interval_unit,
                        tz_name=sched.timezone,
                    )
                    rule.first_due_at = first_due_utc
                    rule.next_due_at = first_due_utc

            occ, _ = await eval_service.evaluate_schedule_locked(
                schedule=sched,
                evaluation_at=now_utc,
                trigger_reason=OccurrenceTriggerReason.CATCH_UP_RESUME,
                skipped_reason=SkippedCycleReason.SCHEDULE_PAUSED,
            )
            if occ is not None:
                catchup_count += 1

        batch.status = (
            BatchStatus.PARTIALLY_ACTIVE.value if has_rejected else BatchStatus.ACTIVE.value
        )
        batch.resumed_at = now_utc
        batch.resumed_by_user_id = actor_id
        batch.updated_by_user_id = actor_id
        batch.updated_at = now_utc

        await self.session.commit()
        loaded = await self.repo.get_batch_by_id(org_id, batch.id, with_children=True)
        if loaded is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        logger.info(
            "PM assignment batch resumed",
            batch_id=str(loaded.id),
            batch_code=loaded.batch_code,
            status=loaded.status,
            catchup_occurrences_created=catchup_count,
        )
        return _serialize_batch_detail(loaded, scoped_asset_ids=scoped_set)

    # ── Archive Assignment Batch (No Hard Delete) ─────────────────────────────

    async def archive_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        batch_id: UUID,
    ) -> AssignmentBatchDetailOut:
        """Archive a batch and its child schedules while preserving historical rows."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.assignments.archive",
        )
        assert auth.organization_id is not None and auth.user_id is not None
        org_id = auth.organization_id
        actor_id = auth.user_id

        batch = await self.repo.get_batch_by_id(
            org_id,
            batch_id,
            for_update=True,
            with_children=True,
        )
        if batch is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        if batch.status == BatchStatus.ARCHIVED.value:
            raise AssignmentBatchStateError("Assignment batch is already archived.")

        now_utc = datetime.now(timezone.utc)
        batch.status = BatchStatus.ARCHIVED.value
        batch.archived_at = now_utc
        batch.archived_by_user_id = actor_id
        batch.updated_by_user_id = actor_id
        batch.updated_at = now_utc

        for ba in batch.batch_assets:
            if ba.activation_status != BatchAssetActivationStatus.REJECTED.value:
                ba.activation_status = BatchAssetActivationStatus.ARCHIVED.value
                ba.updated_at = now_utc
        for sched in batch.schedules:
            if sched.status != ScheduleStatus.REJECTED.value:
                sched.status = ScheduleStatus.ARCHIVED.value
                sched.archived_at = now_utc
                sched.updated_by_user_id = actor_id
                sched.updated_at = now_utc

        await self.session.commit()
        loaded = await self.repo.get_batch_by_id(org_id, batch.id, with_children=True)
        if loaded is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")
        return _serialize_batch_detail(loaded)

    # ── Read Assignment Batches & Asset-Level PM Schedules ────────────────────

    async def list_assignment_batches(
        self,
        *,
        user_authorization: str | None,
        status: BatchStatus | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        search: str | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> AssignmentBatchListResponse:
        """List Assignment Batches within the caller's org, visibility, and location scope."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.assignments.view",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        items, total = await self.repo.list_batches(
            auth.organization_id,
            status=status,
            assignee_type=assignee_type,
            assignee_user_id=assignee_user_id,
            assignee_team_id=assignee_team_id,
            search=search,
            visibility_scope=auth.visibility_scope,
            caller_user_id=auth.user_id,
            caller_team_ids=auth.team_ids,
            accessible_asset_ids=auth.accessible_asset_ids,
            page=page,
            page_size=page_size,
        )
        scoped_set = (
            set(auth.accessible_asset_ids) if auth.accessible_asset_ids is not None else None
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        return AssignmentBatchListResponse(
            items=[_serialize_batch_summary(b, scoped_asset_ids=scoped_set) for b in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_assignment_batch(
        self,
        *,
        user_authorization: str | None,
        batch_id: UUID,
    ) -> AssignmentBatchDetailOut:
        """Retrieve one Assignment Batch with its child assets and independent schedules."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.assignments.view",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        batch = await self.repo.get_batch_by_id(
            auth.organization_id,
            batch_id,
            with_children=True,
        )
        if batch is None:
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        if not _is_caller_assigned(
            assignee_type=batch.assignee_type,
            assignee_user_id=batch.assignee_user_id,
            assignee_team_id=batch.assignee_team_id,
            auth=auth,
        ):
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        scoped_set = (
            set(auth.accessible_asset_ids) if auth.accessible_asset_ids is not None else None
        )
        if scoped_set is not None and not any(
            ba.asset_id in scoped_set for ba in batch.batch_assets
        ):
            raise AssignmentBatchNotFoundError(f"Assignment batch '{batch_id}' was not found.")

        return _serialize_batch_detail(batch, scoped_asset_ids=scoped_set)

    async def list_schedules(
        self,
        *,
        user_authorization: str | None,
        asset_id: UUID | None = None,
        assignment_batch_id: UUID | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        status: ScheduleStatus | None = None,
        effective_from: date | None = None,
        effective_to: date | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> PmScheduleListResponse:
        """List asset-level PM Schedules scoped to org, assignee visibility, and location scope."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.schedules.view",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        items, total = await self.repo.list_schedules(
            auth.organization_id,
            asset_id=asset_id,
            assignment_batch_id=assignment_batch_id,
            assignee_type=assignee_type,
            assignee_user_id=assignee_user_id,
            assignee_team_id=assignee_team_id,
            status=status,
            effective_from=effective_from,
            effective_to=effective_to,
            visibility_scope=auth.visibility_scope,
            caller_user_id=auth.user_id,
            caller_team_ids=auth.team_ids,
            accessible_asset_ids=auth.accessible_asset_ids,
            page=page,
            page_size=page_size,
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        return PmScheduleListResponse(
            items=[_serialize_schedule_summary(s) for s in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def get_schedule_detail(
        self,
        *,
        user_authorization: str | None,
        schedule_id: UUID,
    ) -> PmScheduleDetailOut:
        """Retrieve one asset-level PM Schedule and ONLY its own checkpoint rules."""
        auth = await self.core_client.authorize(
            user_authorization=user_authorization,
            required_permission="pm.schedules.view",
        )
        assert auth.organization_id is not None and auth.user_id is not None

        schedule = await self.repo.get_schedule_by_id(auth.organization_id, schedule_id)
        if schedule is None:
            raise PmScheduleNotFoundError(f"PM schedule '{schedule_id}' was not found.")

        if not _is_caller_assigned(
            assignee_type=schedule.assignee_type,
            assignee_user_id=schedule.assignee_user_id,
            assignee_team_id=schedule.assignee_team_id,
            auth=auth,
        ):
            raise PmScheduleNotFoundError(f"PM schedule '{schedule_id}' was not found.")

        if (
            auth.accessible_asset_ids is not None
            and schedule.asset_id not in set(auth.accessible_asset_ids)
        ):
            raise PmScheduleNotFoundError(f"PM schedule '{schedule_id}' was not found.")

        return _serialize_schedule_detail(schedule)
