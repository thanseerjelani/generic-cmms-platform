"""Authoritative business service for MaintOps Core Work Orders (Phase 4 Vertical Slice).

Centralizes:
1. Live-validated, idempotent PM Work Order generation from ``pm.work_order.create.requested.v1``.
2. Independent organization-level verification policy snapshotting
   (``core.organization_settings.require_work_order_verification``).
3. Centralized Work Order lifecycle transitions with append-only status history and
   transactional Core outbox emission (``work_order.pm_created.v1``,
   ``work_order.pm_verified.v1``, ``work_order.pm_closed.v1``, ``work_order.pm_cancelled.v1``).
4. RBAC + organization/location/assignee scope enforcement (permission codes only, zero
   hardcoded role names, IDOR-safe 404 responses).
5. Internal PM occurrence lookup for reconciliation.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.events.outbox import enqueue_outbox_event
from app.events.schemas import (
    EventEnvelope,
    PmWorkOrderCreateRequestedV1Payload,
    PmWorkOrderCreateRequestedV2Payload,
    WorkOrderLifecycleNotificationV1Payload,
    WorkOrderPmCancelledV1Payload,
    WorkOrderPmClosedV1Payload,
    WorkOrderPmCreatedV1Payload,
    WorkOrderPmVerifiedV1Payload,
)
from app.modules.access_control.repository import AccessControlRepository
from app.modules.assets.enums import AssetStatus
from app.modules.assets.models.asset import Asset
from app.modules.checklists.enums import TemplateVersionState
from app.modules.checklists.models.template import (
    ChecklistTemplateGroup,
    ChecklistTemplateVersion,
)
from app.modules.identity.models import (
    Organization,
    OrganizationSetting,
    Team,
    TeamExternalMember,
    TeamMembership,
    User,
)
from app.modules.locations.repositories.location_repository import LocationRepository
from app.modules.work_orders.code_generator import generate_work_order_number
from app.modules.work_orders.enums import (
    WorkOrderAssigneeType,
    WorkOrderPriority,
    WorkOrderSourceType,
    WorkOrderStatus,
    WorkType,
)
from app.modules.work_orders.exceptions import (
    PmWorkOrderGenerationRejectedError,
    WorkOrderNotFoundError,
    WorkOrderStateTransitionError,
    WorkOrderValidationError,
)
from app.modules.work_orders.models import (
    WorkOrder,
    WorkOrderAssignment,
    WorkOrderChecklist,
    WorkOrderOrigin,
    WorkOrderStatusHistory,
)
from app.modules.work_orders.permissions import (
    WORK_ORDER_SCOPED_VIEW_PERMISSIONS,
    WORK_ORDERS_EXECUTE_OVERRIDE,
)
from app.modules.work_orders.repository import WorkOrderRepository
from app.modules.work_orders.schemas import (
    InternalPmWorkOrderLookupResponse,
    NormalizedChecklistSourceInput,
    NormalizedCheckpointRuleInput,
    NormalizedPmChecklistInput,
    PaginatedWorkOrderListResponse,
    ValidatedPmChecklistSnapshot,
    WorkOrderAssignmentOut,
    WorkOrderAssignmentRequest,
    WorkOrderChecklistOut,
    WorkOrderDetailOut,
    WorkOrderOriginOut,
    WorkOrderStatusHistoryOut,
    WorkOrderSummaryOut,
)


class WorkOrderService:
    """Core Work Order orchestration and lifecycle engine."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = WorkOrderRepository(session)

    # ── Serialization Helpers ────────────────────────────────────────────────

    @staticmethod
    def _active_assignment(wo: WorkOrder) -> WorkOrderAssignment | None:
        for assignment in wo.assignments:
            if assignment.is_active:
                return assignment
        return None

    @classmethod
    def _to_summary(cls, wo: WorkOrder) -> WorkOrderSummaryOut:
        active = cls._active_assignment(wo)
        origin = wo.origin
        return WorkOrderSummaryOut(
            id=wo.id,
            work_order_number=wo.work_order_number,
            organization_id=wo.organization_id,
            title=wo.title,
            description=wo.description,
            work_type=WorkType(wo.work_type),
            priority=WorkOrderPriority(wo.priority),
            source_type=WorkOrderSourceType(wo.source_type),
            asset_id=wo.asset_id,
            location_id=wo.location_id,
            status=WorkOrderStatus(wo.status),
            requires_verification=wo.requires_verification,
            requires_approval=wo.requires_approval,
            approved_at=wo.approved_at,
            scheduled_start_at=wo.scheduled_start_at,
            due_at=wo.due_at,
            started_at=wo.started_at,
            completed_at=wo.completed_at,
            verified_at=wo.verified_at,
            closed_at=wo.closed_at,
            cancelled_at=wo.cancelled_at,
            cancellation_reason=wo.cancellation_reason,
            active_assignment=(
                WorkOrderAssignmentOut.model_validate(active) if active is not None else None
            ),
            pm_occurrence_id=origin.pm_occurrence_id if origin else None,
            pm_schedule_id=origin.pm_schedule_id if origin else None,
            pm_assignment_batch_id=origin.pm_assignment_batch_id if origin else None,
            created_at=wo.created_at,
            updated_at=wo.updated_at,
        )

    @classmethod
    def _to_detail(cls, wo: WorkOrder) -> WorkOrderDetailOut:
        summary = cls._to_summary(wo)
        return WorkOrderDetailOut(
            **summary.model_dump(),
            completion_notes=wo.completion_notes,
            verification_notes=wo.verification_notes,
            closure_notes=wo.closure_notes,
            correlation_id=wo.correlation_id,
            origin=WorkOrderOriginOut.model_validate(wo.origin) if wo.origin else None,
            checklist=(
                WorkOrderChecklistOut.model_validate(wo.checklist) if wo.checklist else None
            ),
            assignments=[WorkOrderAssignmentOut.model_validate(a) for a in wo.assignments],
            status_history=[
                WorkOrderStatusHistoryOut.model_validate(h) for h in wo.status_history
            ],
        )

    # ── Scope & Access Control Helpers ───────────────────────────────────────

    async def _resolve_user_scope(
        self,
        user: User,
    ) -> tuple[bool, set[UUID] | None, set[UUID]]:
        """Return ``(has_scoped_view, scoped_location_ids, user_team_ids)``."""
        ac_repo = AccessControlRepository(self.session)
        perms = await ac_repo.get_effective_permissions(user.id)
        has_scoped_view = bool(perms & WORK_ORDER_SCOPED_VIEW_PERMISSIONS)

        loc_repo = LocationRepository(self.session)
        scoped_location_ids = await loc_repo.get_scoped_location_ids(user.id)

        team_rows = (
            await self.session.execute(
                select(TeamMembership.team_id)
                .join(Team, Team.id == TeamMembership.team_id)
                .where(
                    TeamMembership.user_id == user.id,
                    Team.organization_id == user.organization_id,
                    Team.status == "ACTIVE",
                )
            )
        ).scalars()
        user_team_ids = set(team_rows)
        return has_scoped_view, scoped_location_ids, user_team_ids

    async def _has_execution_override(self, user: User) -> bool:
        """Return True when the user holds ``work_orders.execute_override``."""
        ac_repo = AccessControlRepository(self.session)
        perms = await ac_repo.get_effective_permissions(user.id)
        return WORK_ORDERS_EXECUTE_OVERRIDE in perms

    def _is_user_assigned(
        self,
        wo: WorkOrder,
        *,
        user_id: UUID,
        user_team_ids: set[UUID],
    ) -> bool:
        active = self._active_assignment(wo)
        if active is None:
            return False
        if active.assignee_type == WorkOrderAssigneeType.USER.value:
            return active.user_id == user_id
        return active.team_id is not None and active.team_id in user_team_ids

    async def _get_authorized_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        for_update: bool = False,
        require_assigned_if_unscoped: bool = True,
    ) -> WorkOrder:
        """Load a Work Order and enforce org, location, and assignee scope (404 on denial)."""
        if user.organization_id is None:
            raise WorkOrderNotFoundError("Work order not found.")

        wo = await self.repo.get_by_id(
            work_order_id,
            organization_id=user.organization_id,
            for_update=for_update,
            include_details=True,
        )
        if wo is None:
            raise WorkOrderNotFoundError("Work order not found.")

        has_scoped_view, scoped_location_ids, user_team_ids = await self._resolve_user_scope(user)
        if scoped_location_ids is not None:
            if wo.location_id is None or wo.location_id not in scoped_location_ids:
                raise WorkOrderNotFoundError("Work order not found.")

        if require_assigned_if_unscoped and not has_scoped_view:
            if not self._is_user_assigned(wo, user_id=user.id, user_team_ids=user_team_ids):
                raise WorkOrderNotFoundError("Work order not found.")

        return wo

    # ── Assignee Validation Helper ───────────────────────────────────────────

    async def _validate_live_assignee(
        self,
        *,
        organization_id: UUID,
        assignee_type: str,
        user_id: UUID | None,
        team_id: UUID | None,
        for_pm_generation: bool = False,
    ) -> None:
        """Validate live active USER or TEAM (with >=1 active member) in organization."""
        if assignee_type == WorkOrderAssigneeType.USER.value:
            if user_id is None or team_id is not None:
                msg = "USER assignee requires user_id and forbids team_id."
                if for_pm_generation:
                    raise PmWorkOrderGenerationRejectedError("INVALID_ASSIGNEE_CARDINALITY", msg)
                raise WorkOrderValidationError(msg)
            tech = (
                await self.session.execute(
                    select(User).where(
                        User.id == user_id,
                        User.organization_id == organization_id,
                    )
                )
            ).scalar_one_or_none()
            if tech is None:
                msg = "Assigned user was not found in this organization."
                if for_pm_generation:
                    raise PmWorkOrderGenerationRejectedError("ASSIGNEE_USER_NOT_FOUND", msg)
                raise WorkOrderValidationError(msg)
            if tech.status != "ACTIVE":
                msg = f"Assigned user is not active (status: {tech.status})."
                if for_pm_generation:
                    raise PmWorkOrderGenerationRejectedError("ASSIGNEE_USER_INACTIVE", msg)
                raise WorkOrderValidationError(msg)
            return

        if assignee_type == WorkOrderAssigneeType.TEAM.value:
            if team_id is None or user_id is not None:
                msg = "TEAM assignee requires team_id and forbids user_id."
                if for_pm_generation:
                    raise PmWorkOrderGenerationRejectedError("INVALID_ASSIGNEE_CARDINALITY", msg)
                raise WorkOrderValidationError(msg)
            team = (
                await self.session.execute(
                    select(Team).where(
                        Team.id == team_id,
                        Team.organization_id == organization_id,
                    )
                )
            ).scalar_one_or_none()
            if team is None:
                msg = "Assigned team was not found in this organization."
                if for_pm_generation:
                    raise PmWorkOrderGenerationRejectedError("ASSIGNEE_TEAM_NOT_FOUND", msg)
                raise WorkOrderValidationError(msg)
            if team.status != "ACTIVE":
                msg = f"Assigned team is not active (status: {team.status})."
                if for_pm_generation:
                    raise PmWorkOrderGenerationRejectedError("ASSIGNEE_TEAM_INACTIVE", msg)
                raise WorkOrderValidationError(msg)
            if team.team_type == "EXTERNAL":
                ext_member_id = (
                    await self.session.execute(
                        select(TeamExternalMember.id)
                        .where(TeamExternalMember.team_id == team.id)
                        .limit(1)
                    )
                ).scalar_one_or_none()
                if ext_member_id is None:
                    msg = "External team must contain at least one member."
                    if for_pm_generation:
                        raise PmWorkOrderGenerationRejectedError("ASSIGNEE_TEAM_EMPTY", msg)
                    raise WorkOrderValidationError(msg)
                return
            active_member_id = (
                await self.session.execute(
                    select(TeamMembership.user_id)
                    .join(User, User.id == TeamMembership.user_id)
                    .where(
                        TeamMembership.team_id == team.id,
                        User.organization_id == organization_id,
                        User.status == "ACTIVE",
                    )
                    .limit(1)
                )
            ).scalar_one_or_none()
            if active_member_id is None:
                msg = "Assigned team must contain at least one active member."
                if for_pm_generation:
                    raise PmWorkOrderGenerationRejectedError("ASSIGNEE_TEAM_EMPTY", msg)
                raise WorkOrderValidationError(msg)
            return

        msg = f"Unsupported assignee_type '{assignee_type}'."
        if for_pm_generation:
            raise PmWorkOrderGenerationRejectedError("INVALID_ASSIGNEE_TYPE", msg)
        raise WorkOrderValidationError(msg)

    # ── Outbox Emission Helpers ──────────────────────────────────────────────

    def _enqueue_pm_created_event(
        self,
        wo: WorkOrder,
        origin: WorkOrderOrigin,
        *,
        correlation_id: str | None,
    ) -> None:
        if (
            origin.pm_occurrence_id is None
            or origin.pm_schedule_id is None
            or origin.pm_assignment_batch_id is None
            or origin.idempotency_key is None
        ):
            return
        payload = WorkOrderPmCreatedV1Payload(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_number=wo.work_order_number,
            work_order_status=wo.status,
            requires_verification=wo.requires_verification,
            pm_occurrence_id=origin.pm_occurrence_id,
            pm_schedule_id=origin.pm_schedule_id,
            pm_assignment_batch_id=origin.pm_assignment_batch_id,
            idempotency_key=origin.idempotency_key,
            asset_id=wo.asset_id,
            created_at=wo.created_at,
        )
        enqueue_outbox_event(
            self.session,
            EventEnvelope(
                event_type="work_order.pm_created.v1",
                event_version=1,
                producer="main-backend",
                aggregate_type="work_order",
                aggregate_id=str(wo.id),
                organization_id=wo.organization_id,
                correlation_id=correlation_id or wo.correlation_id,
                payload=payload,
            ),
        )

    def _enqueue_pm_verified_event(
        self,
        wo: WorkOrder,
        *,
        actor_user_id: UUID | None,
        correlation_id: str | None,
    ) -> None:
        if wo.source_type != WorkOrderSourceType.PM_OCCURRENCE.value or wo.origin is None:
            return
        origin = wo.origin
        if (
            origin.pm_occurrence_id is None
            or origin.pm_schedule_id is None
            or origin.pm_assignment_batch_id is None
            or wo.verified_at is None
        ):
            return
        payload = WorkOrderPmVerifiedV1Payload(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_number=wo.work_order_number,
            pm_occurrence_id=origin.pm_occurrence_id,
            pm_schedule_id=origin.pm_schedule_id,
            pm_assignment_batch_id=origin.pm_assignment_batch_id,
            asset_id=wo.asset_id,
            requires_verification=True,
            verified_at=wo.verified_at,
            verified_by_user_id=actor_user_id,
        )
        enqueue_outbox_event(
            self.session,
            EventEnvelope(
                event_type="work_order.pm_verified.v1",
                event_version=1,
                producer="main-backend",
                aggregate_type="work_order",
                aggregate_id=str(wo.id),
                organization_id=wo.organization_id,
                correlation_id=correlation_id or wo.correlation_id,
                payload=payload,
            ),
        )

    def _enqueue_pm_closed_event(
        self,
        wo: WorkOrder,
        *,
        actor_user_id: UUID | None,
        correlation_id: str | None,
    ) -> None:
        if wo.source_type != WorkOrderSourceType.PM_OCCURRENCE.value or wo.origin is None:
            return
        origin = wo.origin
        if (
            origin.pm_occurrence_id is None
            or origin.pm_schedule_id is None
            or origin.pm_assignment_batch_id is None
            or wo.closed_at is None
        ):
            return
        payload = WorkOrderPmClosedV1Payload(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_number=wo.work_order_number,
            pm_occurrence_id=origin.pm_occurrence_id,
            pm_schedule_id=origin.pm_schedule_id,
            pm_assignment_batch_id=origin.pm_assignment_batch_id,
            asset_id=wo.asset_id,
            requires_verification=False,
            closed_at=wo.closed_at,
            closed_by_user_id=actor_user_id,
        )
        enqueue_outbox_event(
            self.session,
            EventEnvelope(
                event_type="work_order.pm_closed.v1",
                event_version=1,
                producer="main-backend",
                aggregate_type="work_order",
                aggregate_id=str(wo.id),
                organization_id=wo.organization_id,
                correlation_id=correlation_id or wo.correlation_id,
                payload=payload,
            ),
        )

    def _enqueue_pm_cancelled_event(
        self,
        wo: WorkOrder,
        *,
        actor_user_id: UUID | None,
        correlation_id: str | None,
    ) -> None:
        if wo.source_type != WorkOrderSourceType.PM_OCCURRENCE.value or wo.origin is None:
            return
        origin = wo.origin
        if (
            origin.pm_occurrence_id is None
            or origin.pm_schedule_id is None
            or origin.pm_assignment_batch_id is None
            or wo.cancelled_at is None
            or not wo.cancellation_reason
        ):
            return
        payload = WorkOrderPmCancelledV1Payload(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_number=wo.work_order_number,
            pm_occurrence_id=origin.pm_occurrence_id,
            pm_schedule_id=origin.pm_schedule_id,
            pm_assignment_batch_id=origin.pm_assignment_batch_id,
            asset_id=wo.asset_id,
            cancelled_at=wo.cancelled_at,
            cancelled_by_user_id=actor_user_id,
            cancellation_reason=wo.cancellation_reason,
        )
        enqueue_outbox_event(
            self.session,
            EventEnvelope(
                event_type="work_order.pm_cancelled.v1",
                event_version=1,
                producer="main-backend",
                aggregate_type="work_order",
                aggregate_id=str(wo.id),
                organization_id=wo.organization_id,
                correlation_id=correlation_id or wo.correlation_id,
                payload=payload,
            ),
        )

    async def _enqueue_lifecycle_notification(
        self,
        wo: WorkOrder,
        *,
        event_type: str,
        previous_status: str | None = None,
        actor: User | None = None,
        reason: str | None = None,
        occurred_at: datetime | None = None,
        include_governance: bool = True,
        include_assignee: bool = False,
        exclude_actor: bool = True,
        override_assignee_type: str | None = None,
        override_assignee_user_id: UUID | None = None,
        override_assignee_team_id: UUID | None = None,
    ) -> None:
        """Enqueue a user-facing notification outbox event for a Work Order transition."""
        from app.modules.users.recipient_resolver import resolve_notification_recipients

        active = self._active_assignment(wo)
        assignee_type = override_assignee_type or (active.assignee_type if active else None)
        assignee_user_id = (
            override_assignee_user_id
            if override_assignee_type is not None
            else (active.user_id if active else None)
        )
        assignee_team_id = (
            override_assignee_team_id
            if override_assignee_type is not None
            else (active.team_id if active else None)
        )

        recipients = await resolve_notification_recipients(
            self.session,
            wo.organization_id,
            include_governance=include_governance,
            assignee_type=assignee_type if include_assignee else None,
            assignee_user_id=assignee_user_id if include_assignee else None,
            assignee_team_id=assignee_team_id if include_assignee else None,
            exclude_user_id=(actor.id if (exclude_actor and actor is not None) else None),
        )
        if not recipients:
            return

        asset_row = (
            await self.session.execute(
                select(Asset.name, Asset.asset_code).where(Asset.id == wo.asset_id)
            )
        ).first()
        asset_name = asset_row[0] if asset_row else None
        asset_code = asset_row[1] if asset_row else None

        assignee_name: str | None = None
        if assignee_type == WorkOrderAssigneeType.USER.value and assignee_user_id is not None:
            assignee_name = (
                await self.session.execute(
                    select(User.full_name).where(User.id == assignee_user_id)
                )
            ).scalar_one_or_none()
        elif assignee_type == WorkOrderAssigneeType.TEAM.value and assignee_team_id is not None:
            assignee_name = (
                await self.session.execute(
                    select(Team.name).where(Team.id == assignee_team_id)
                )
            ).scalar_one_or_none()

        payload = WorkOrderLifecycleNotificationV1Payload(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_number=wo.work_order_number,
            title=wo.title,
            status=wo.status,
            previous_status=previous_status,
            priority=wo.priority,
            work_type=wo.work_type,
            source_type=wo.source_type,
            asset_id=wo.asset_id,
            asset_name=asset_name,
            asset_code=asset_code,
            actor_user_id=actor.id if actor is not None else None,
            actor_name=actor.full_name if actor is not None else "System",
            assignee_type=assignee_type,
            assignee_user_id=assignee_user_id,
            assignee_team_id=assignee_team_id,
            assignee_name=assignee_name,
            recipient_user_ids=recipients,
            reason=reason,
            occurred_at=occurred_at or datetime.now(timezone.utc),
        )
        enqueue_outbox_event(
            self.session,
            EventEnvelope(
                event_type=event_type,
                event_version=1,
                producer="main-backend",
                aggregate_type="work_order",
                aggregate_id=str(wo.id),
                organization_id=wo.organization_id,
                correlation_id=wo.correlation_id,
                payload=payload,
            ),
        )

    # ── PM Work Order Creation (Authoritative Command Handler) ───────────────

    async def validate_and_normalize_pm_checklist_bundle(
        self,
        *,
        organization_id: UUID,
        bundle: NormalizedPmChecklistInput,
    ) -> ValidatedPmChecklistSnapshot:
        """Validate 1..N published Checklist sources and per-checkpoint version provenance."""
        ordered_sources = sorted(
            bundle.sources,
            key=lambda s: (s.display_order, str(s.checklist_template_version_id)),
        )
        seen_version_ids: set[UUID] = set()
        for src in ordered_sources:
            if src.checklist_template_version_id in seen_version_ids:
                raise PmWorkOrderGenerationRejectedError(
                    "DUPLICATE_CHECKLIST_SOURCE",
                    f"Duplicate source version '{src.checklist_template_version_id}' in snapshot.",
                )
            seen_version_ids.add(src.checklist_template_version_id)

        version_rows = (
            await self.session.execute(
                select(ChecklistTemplateVersion)
                .options(
                    selectinload(ChecklistTemplateVersion.template),
                    selectinload(ChecklistTemplateVersion.checkpoints),
                    selectinload(ChecklistTemplateVersion.groups).selectinload(
                        ChecklistTemplateGroup.checkpoints
                    ),
                )
                .where(ChecklistTemplateVersion.id.in_(list(seen_version_ids)))
            )
        ).scalars().all()
        versions_by_id = {v.id: v for v in version_rows}

        source_snapshots: list[dict[str, Any]] = []
        valid_cp_map: dict[UUID, dict[UUID, Any]] = {}
        for idx, src in enumerate(ordered_sources, start=1):
            version = versions_by_id.get(src.checklist_template_version_id)
            if (
                version is None
                or version.template is None
                or version.template.organization_id != organization_id
                or version.template_id != src.checklist_template_id
            ):
                raise PmWorkOrderGenerationRejectedError(
                    "CHECKLIST_VERSION_NOT_FOUND",
                    "Pinned checklist template version was not found in this organization.",
                )
            if version.state != TemplateVersionState.PUBLISHED.value:
                raise PmWorkOrderGenerationRejectedError(
                    "CHECKLIST_VERSION_NOT_PUBLISHED",
                    f"Checklist template version state is '{version.state}'; must be PUBLISHED.",
                )
            if (
                src.checklist_template_code is not None
                and src.checklist_template_code != version.template.template_code
            ):
                raise PmWorkOrderGenerationRejectedError(
                    "CONFLICTING_CHECKLIST_SOURCE_METADATA",
                    "Source checklist template code does not match Core authoritative record.",
                )
            if (
                src.checklist_template_name is not None
                and src.checklist_template_name != version.template.name
            ):
                raise PmWorkOrderGenerationRejectedError(
                    "CONFLICTING_CHECKLIST_SOURCE_METADATA",
                    "Source checklist template name does not match Core authoritative record.",
                )
            if (
                src.checklist_version_number is not None
                and src.checklist_version_number != version.version_number
            ):
                raise PmWorkOrderGenerationRejectedError(
                    "CONFLICTING_CHECKLIST_SOURCE_METADATA",
                    "Source checklist version number does not match Core authoritative record.",
                )

            cp_by_id: dict[UUID, Any] = {cp.id: cp for cp in version.checkpoints}
            for grp in version.groups:
                for cp in grp.checkpoints:
                    cp_by_id[cp.id] = cp
            valid_cp_map[version.id] = cp_by_id
            source_snapshots.append(
                {
                    "checklist_template_id": str(version.template_id),
                    "checklist_template_version_id": str(version.id),
                    "checklist_template_code": version.template.template_code,
                    "checklist_template_name": version.template.name,
                    "checklist_version_number": version.version_number,
                    "display_order": idx,
                }
            )

        seen_cp_keys: set[tuple[UUID, UUID]] = set()
        normalized_rules: list[dict[str, Any]] = []
        for rule in bundle.checkpoint_rules:
            version = versions_by_id.get(rule.checklist_template_version_id)
            if version is None:
                raise PmWorkOrderGenerationRejectedError(
                    "CHECKPOINT_SOURCE_NOT_IN_BUNDLE",
                    f"Checkpoint '{rule.template_checkpoint_id}' references undeclared "
                    f"version '{rule.checklist_template_version_id}'.",
                )
            if rule.checklist_template_id != version.template_id:
                raise PmWorkOrderGenerationRejectedError(
                    "CHECKLIST_VERSION_MISMATCH",
                    f"Checkpoint '{rule.template_checkpoint_id}' source checklist_template_id "
                    "does not match version.",
                )
            cp_key = (rule.checklist_template_version_id, rule.template_checkpoint_id)
            if cp_key in seen_cp_keys:
                raise PmWorkOrderGenerationRejectedError(
                    "DUPLICATE_CHECKPOINT_IDENTITY",
                    f"Duplicate checkpoint '{rule.template_checkpoint_id}' within version "
                    f"'{rule.checklist_template_version_id}'.",
                )
            seen_cp_keys.add(cp_key)

            core_cp = valid_cp_map[version.id].get(rule.template_checkpoint_id)
            if core_cp is None:
                raise PmWorkOrderGenerationRejectedError(
                    "CHECKPOINT_NOT_IN_TEMPLATE_VERSION",
                    "One or more occurrence checkpoints do not belong to the pinned "
                    "template version.",
                )
            if rule.response_type != core_cp.response_type:
                raise PmWorkOrderGenerationRejectedError(
                    "INVALID_RESPONSE_TYPE_SNAPSHOT",
                    f"Checkpoint '{rule.template_checkpoint_id}' response_type "
                    f"'{rule.response_type}' does not match Core '{core_cp.response_type}'.",
                )

            dumped = rule.model_dump(mode="json")
            dumped["checklist_template_id"] = str(version.template_id)
            dumped["checklist_template_version_id"] = str(version.id)
            dumped["checklist_template_code"] = version.template.template_code
            dumped["checklist_template_name"] = version.template.name
            dumped["checklist_version_number"] = version.version_number
            normalized_rules.append(dumped)

        primary = versions_by_id[ordered_sources[0].checklist_template_version_id]
        return ValidatedPmChecklistSnapshot(
            primary_template_id=primary.template_id,
            primary_version_id=primary.id,
            primary_template_code=primary.template.template_code,
            primary_template_name=primary.template.name,
            primary_version_number=primary.version_number,
            is_multi_checklist=len(source_snapshots) > 1,
            checklist_sources_snapshot=source_snapshots,
            checkpoint_rules_snapshot=normalized_rules,
        )

    @staticmethod
    def _bundle_from_legacy_pm_command(
        payload: PmWorkOrderCreateRequestedV1Payload,
    ) -> NormalizedPmChecklistInput:
        return NormalizedPmChecklistInput(
            sources=[
                NormalizedChecklistSourceInput(
                    checklist_template_id=payload.checklist_template_id,
                    checklist_template_version_id=payload.checklist_template_version_id,
                    display_order=1,
                )
            ],
            checkpoint_rules=[
                NormalizedCheckpointRuleInput(
                    occurrence_checkpoint_rule_id=cp.occurrence_checkpoint_rule_id,
                    schedule_checkpoint_rule_id=cp.schedule_checkpoint_rule_id,
                    checklist_template_id=payload.checklist_template_id,
                    checklist_template_version_id=payload.checklist_template_version_id,
                    checklist_template_code=payload.checklist_template_code_snapshot,
                    checklist_template_name=payload.checklist_template_name_snapshot,
                    checklist_version_number=payload.checklist_version_number_snapshot,
                    template_group_id=cp.template_group_id,
                    template_checkpoint_id=cp.template_checkpoint_id,
                    checkpoint_code=cp.checkpoint_code,
                    group_name=cp.group_name,
                    prompt=cp.prompt,
                    response_type=cp.response_type,
                    is_required=cp.is_required,
                    instructions=cp.instructions,
                    unit=cp.unit,
                    expected_value=cp.expected_value,
                    display_order=cp.display_order,
                    frequency_type=cp.frequency_type,
                    interval_value=cp.interval_value,
                    interval_unit=cp.interval_unit,
                    photo_evidence_policy=cp.photo_evidence_policy,
                    video_evidence_policy=cp.video_evidence_policy,
                    document_evidence_policy=cp.document_evidence_policy,
                    rule_due_at=cp.rule_due_at,
                )
                for cp in payload.checkpoint_rules
            ],
        )

    @staticmethod
    def _bundle_from_v2_pm_command(
        payload: PmWorkOrderCreateRequestedV2Payload,
    ) -> NormalizedPmChecklistInput:
        return NormalizedPmChecklistInput(
            sources=[
                NormalizedChecklistSourceInput(
                    checklist_template_id=src.checklist_template_id,
                    checklist_template_version_id=src.checklist_template_version_id,
                    checklist_template_code=src.checklist_template_code,
                    checklist_template_name=src.checklist_template_name,
                    checklist_version_number=src.checklist_version_number,
                    display_order=src.display_order,
                )
                for src in payload.checklist_sources
            ],
            checkpoint_rules=[
                NormalizedCheckpointRuleInput(
                    occurrence_checkpoint_rule_id=cp.occurrence_checkpoint_rule_id,
                    schedule_checkpoint_rule_id=cp.schedule_checkpoint_rule_id,
                    checklist_template_id=cp.checklist_template_id,
                    checklist_template_version_id=cp.checklist_template_version_id,
                    checklist_template_code=cp.checklist_template_code,
                    checklist_template_name=cp.checklist_template_name,
                    checklist_version_number=cp.checklist_version_number,
                    template_group_id=cp.template_group_id,
                    template_checkpoint_id=cp.template_checkpoint_id,
                    checkpoint_code=cp.checkpoint_code,
                    group_name=cp.group_name,
                    prompt=cp.prompt,
                    response_type=cp.response_type,
                    is_required=cp.is_required,
                    instructions=cp.instructions,
                    unit=cp.unit,
                    expected_value=cp.expected_value,
                    display_order=cp.display_order,
                    frequency_type=cp.frequency_type,
                    interval_value=cp.interval_value,
                    interval_unit=cp.interval_unit,
                    photo_evidence_policy=cp.photo_evidence_policy,
                    video_evidence_policy=cp.video_evidence_policy,
                    document_evidence_policy=cp.document_evidence_policy,
                    rule_due_at=cp.rule_due_at,
                )
                for cp in payload.checkpoint_rules
            ],
        )

    async def create_from_pm_occurrence(
        self,
        payload: PmWorkOrderCreateRequestedV1Payload | PmWorkOrderCreateRequestedV2Payload,
        *,
        correlation_id: str | None = None,
        emit_confirmation_on_duplicate: bool = True,
        normalized_checklist: NormalizedPmChecklistInput | None = None,
    ) -> tuple[WorkOrder, bool]:
        """Validate live Core entities and create (or return existing) PM Work Order.

        Does NOT commit the session so the caller (AMQP consumer or test) can commit
        atomically with ``core.inbox_events`` and ``core.outbox_events``.
        """
        # 1. Server-validate canonical PM contract invariants (OD-4.2)
        if payload.work_type != WorkType.PM.value:
            raise PmWorkOrderGenerationRejectedError(
                "INVALID_WORK_TYPE",
                f"PM generation requires work_type='PM', got '{payload.work_type}'.",
            )
        if payload.source_type != WorkOrderSourceType.PM_OCCURRENCE.value:
            raise PmWorkOrderGenerationRejectedError(
                "INVALID_SOURCE_TYPE",
                f"PM generation requires source_type='PM_OCCURRENCE', got '{payload.source_type}'.",
            )
        if payload.priority != WorkOrderPriority.MEDIUM.value:
            raise PmWorkOrderGenerationRejectedError(
                "INVALID_PM_PRIORITY",
                f"PM generation requires priority='MEDIUM', got '{payload.priority}'.",
            )

        # 2. Fast-path idempotency lookup by pm_occurrence_id or idempotency_key
        existing_by_occ = await self.repo.get_by_pm_occurrence_id(
            organization_id=payload.organization_id,
            pm_occurrence_id=payload.pm_occurrence_id,
            include_details=True,
        )
        if existing_by_occ is not None:
            if emit_confirmation_on_duplicate and existing_by_occ.origin is not None:
                self._enqueue_pm_created_event(
                    existing_by_occ,
                    existing_by_occ.origin,
                    correlation_id=correlation_id,
                )
            return existing_by_occ, False

        existing_by_key = await self.repo.get_by_idempotency_key(
            organization_id=payload.organization_id,
            idempotency_key=payload.idempotency_key,
            include_details=True,
        )
        if existing_by_key is not None:
            if (
                existing_by_key.origin is not None
                and existing_by_key.origin.pm_occurrence_id != payload.pm_occurrence_id
            ):
                raise PmWorkOrderGenerationRejectedError(
                    "PM_IDEMPOTENCY_KEY_CONFLICT",
                    "Idempotency key already belongs to a different PM occurrence.",
                )
            if emit_confirmation_on_duplicate and existing_by_key.origin is not None:
                self._enqueue_pm_created_event(
                    existing_by_key,
                    existing_by_key.origin,
                    correlation_id=correlation_id,
                )
            return existing_by_key, False

        # 3. Live Core validation: organization
        org = (
            await self.session.execute(
                select(Organization).where(Organization.id == payload.organization_id)
            )
        ).scalar_one_or_none()
        if org is None:
            raise PmWorkOrderGenerationRejectedError(
                "ORGANIZATION_NOT_FOUND",
                "Organization was not found.",
            )
        if org.status != "ACTIVE":
            raise PmWorkOrderGenerationRejectedError(
                "ORGANIZATION_INACTIVE",
                f"Organization is not active (status: {org.status}).",
            )

        # 4. Live Core validation: asset
        asset = (
            await self.session.execute(
                select(Asset).where(
                    Asset.id == payload.asset_id,
                    Asset.organization_id == payload.organization_id,
                )
            )
        ).scalar_one_or_none()
        if asset is None:
            raise PmWorkOrderGenerationRejectedError(
                "ASSET_NOT_FOUND",
                "Target asset was not found in this organization.",
            )
        if asset.archived_at is not None:
            raise PmWorkOrderGenerationRejectedError(
                "ASSET_ARCHIVED",
                "Target asset is archived and cannot receive PM Work Orders.",
            )
        if asset.status != AssetStatus.ACTIVE.value:
            raise PmWorkOrderGenerationRejectedError(
                "ASSET_INACTIVE",
                f"Target asset status is '{asset.status}'; only ACTIVE assets are eligible.",
            )

        # 5. Live Core validation: primary assignee (USER or TEAM)
        await self._validate_live_assignee(
            organization_id=payload.organization_id,
            assignee_type=payload.assignee_type,
            user_id=payload.assignee_user_id,
            team_id=payload.assignee_team_id,
            for_pm_generation=True,
        )

        # 6. Live Core validation: pinned published checklist template version(s) & checkpoints
        bundle = normalized_checklist or (
            self._bundle_from_v2_pm_command(payload)
            if isinstance(payload, PmWorkOrderCreateRequestedV2Payload)
            else self._bundle_from_legacy_pm_command(payload)
        )
        validated_snapshot = await self.validate_and_normalize_pm_checklist_bundle(
            organization_id=payload.organization_id,
            bundle=bundle,
        )

        # 7. Snapshot independent organization verification & approval settings
        org_settings = (
            await self.session.execute(
                select(OrganizationSetting).where(
                    OrganizationSetting.organization_id == payload.organization_id
                )
            )
        ).scalar_one_or_none()
        requires_verification = (
            bool(org_settings.require_work_order_verification)
            if org_settings is not None
            else False
        )
        requires_approval = (
            bool(org_settings.require_work_order_approval)
            if org_settings is not None
            else False
        )

        # 8. Persist atomically inside a savepoint to survive concurrent race cleanly
        now = datetime.now(timezone.utc)
        extra_sources = len(validated_snapshot.checklist_sources_snapshot) - 1
        if validated_snapshot.is_multi_checklist and extra_sources > 0:
            title = (
                f"PM: {asset.name} — {validated_snapshot.primary_template_name} "
                f"(+{extra_sources} more)"
            )[:200]
            description = (
                f"Preventive maintenance occurrence {payload.pm_occurrence_code} "
                f"({len(validated_snapshot.checklist_sources_snapshot)} checklists, "
                f"{len(validated_snapshot.checkpoint_rules_snapshot)} checkpoint(s))."
            )
        else:
            title = f"PM: {asset.name} — {validated_snapshot.primary_template_name}"[:200]
            description = (
                f"Preventive maintenance occurrence {payload.pm_occurrence_code} "
                f"(template {validated_snapshot.primary_template_code} "
                f"v{validated_snapshot.primary_version_number}, "
                f"{len(validated_snapshot.checkpoint_rules_snapshot)} checkpoint(s))."
            )
        origin_snapshot = {
            "pm_occurrence_code": payload.pm_occurrence_code,
            "pm_schedule_code": payload.pm_schedule_code,
            "pm_assignment_batch_code": payload.pm_assignment_batch_code,
            "asset_code_snapshot": payload.asset_code_snapshot or asset.asset_code,
            "asset_name_snapshot": payload.asset_name_snapshot or asset.name,
            "assignee_name_snapshot": payload.assignee_name_snapshot,
            "timezone_snapshot": payload.timezone_snapshot,
            "trigger_reason": payload.trigger_reason,
            "schedule_config_snapshot": payload.schedule_config_snapshot,
        }
        checkpoint_rules_json = validated_snapshot.checkpoint_rules_snapshot

        try:
            async with self.session.begin_nested():
                work_order_number = await generate_work_order_number(self.session)
                wo = WorkOrder(
                    work_order_number=work_order_number,
                    organization_id=payload.organization_id,
                    title=title,
                    description=description,
                    work_type=WorkType.PM.value,
                    priority=WorkOrderPriority.MEDIUM.value,
                    source_type=WorkOrderSourceType.PM_OCCURRENCE.value,
                    asset_id=asset.id,
                    location_id=asset.location_id,
                    status=WorkOrderStatus.ASSIGNED.value,
                    requires_verification=requires_verification,
                    requires_approval=requires_approval,
                    scheduled_start_at=payload.scheduled_start_at or payload.due_at,
                    due_at=payload.due_at,
                    correlation_id=correlation_id,
                    created_at=now,
                    updated_at=now,
                )
                self.session.add(wo)
                await self.session.flush()

                origin = WorkOrderOrigin(
                    work_order_id=wo.id,
                    organization_id=payload.organization_id,
                    source_type=WorkOrderSourceType.PM_OCCURRENCE.value,
                    pm_occurrence_id=payload.pm_occurrence_id,
                    pm_schedule_id=payload.pm_schedule_id,
                    pm_assignment_batch_id=payload.pm_assignment_batch_id,
                    idempotency_key=payload.idempotency_key,
                    origin_snapshot=origin_snapshot,
                    created_at=now,
                )
                assignment = WorkOrderAssignment(
                    work_order_id=wo.id,
                    organization_id=payload.organization_id,
                    assignee_type=payload.assignee_type,
                    user_id=payload.assignee_user_id,
                    team_id=payload.assignee_team_id,
                    is_active=True,
                    assigned_at=now,
                )
                checklist = WorkOrderChecklist(
                    work_order_id=wo.id,
                    organization_id=payload.organization_id,
                    checklist_template_id=validated_snapshot.primary_template_id,
                    checklist_template_version_id=validated_snapshot.primary_version_id,
                    template_code_snapshot=validated_snapshot.primary_template_code,
                    template_name_snapshot=validated_snapshot.primary_template_name,
                    version_number_snapshot=validated_snapshot.primary_version_number,
                    is_multi_checklist=validated_snapshot.is_multi_checklist,
                    checklist_sources_snapshot=validated_snapshot.checklist_sources_snapshot,
                    checkpoint_rules_snapshot=checkpoint_rules_json,
                    created_at=now,
                )
                history = WorkOrderStatusHistory(
                    work_order_id=wo.id,
                    organization_id=payload.organization_id,
                    from_status=None,
                    to_status=WorkOrderStatus.ASSIGNED.value,
                    action="CREATED_FROM_PM_OCCURRENCE",
                    actor_system="pm-scheduler",
                    reason=f"Generated from PM occurrence {payload.pm_occurrence_code}.",
                    correlation_id=correlation_id,
                    created_at=now,
                )
                self.session.add_all([origin, assignment, checklist, history])
                await self.session.flush()
        except IntegrityError:
            # Concurrent worker created the Work Order for the same pm_occurrence_id/idempotency_key
            existing = await self.repo.get_by_pm_occurrence_id(
                organization_id=payload.organization_id,
                pm_occurrence_id=payload.pm_occurrence_id,
                include_details=True,
            )
            if existing is None:
                existing = await self.repo.get_by_idempotency_key(
                    organization_id=payload.organization_id,
                    idempotency_key=payload.idempotency_key,
                    include_details=True,
                )
            if existing is None:
                raise
            if (
                existing.origin is not None
                and existing.origin.pm_occurrence_id != payload.pm_occurrence_id
            ):
                raise PmWorkOrderGenerationRejectedError(
                    "PM_IDEMPOTENCY_KEY_CONFLICT",
                    "Idempotency key already belongs to a different PM occurrence.",
                ) from None
            if emit_confirmation_on_duplicate and existing.origin is not None:
                self._enqueue_pm_created_event(
                    existing,
                    existing.origin,
                    correlation_id=correlation_id,
                )
            return existing, False

        self._enqueue_pm_created_event(wo, origin, correlation_id=correlation_id)
        loaded = await self.repo.get_by_id(
            wo.id,
            organization_id=payload.organization_id,
            include_details=True,
        )
        assert loaded is not None
        if self._active_assignment(loaded) is not None:
            await self._enqueue_lifecycle_notification(
                loaded,
                event_type="work_order.assigned.v1",
                previous_status=None,
                actor=None,
                occurred_at=loaded.created_at,
                include_governance=True,
                include_assignee=True,
                exclude_actor=False,
            )
        return loaded, True

    # ── Read Endpoints ───────────────────────────────────────────────────────

    async def _load_display_maps(
        self,
        organization_id: UUID,
        wos: list[WorkOrder],
        *,
        include_actors: bool = False,
    ) -> tuple[dict[UUID, tuple[str | None, str]], dict[UUID, str], dict[UUID, str]]:
        asset_ids = {wo.asset_id for wo in wos}
        user_ids: set[UUID] = set()
        team_ids: set[UUID] = set()
        for wo in wos:
            active = self._active_assignment(wo)
            if active is not None:
                if active.user_id is not None:
                    user_ids.add(active.user_id)
                if active.team_id is not None:
                    team_ids.add(active.team_id)
            if include_actors:
                for hist in wo.status_history:
                    if hist.actor_user_id is not None:
                        user_ids.add(hist.actor_user_id)

        assets_by_id: dict[UUID, tuple[str | None, str]] = {}
        if asset_ids:
            rows = (
                await self.session.execute(
                    select(Asset.id, Asset.asset_code, Asset.name).where(
                        Asset.organization_id == organization_id,
                        Asset.id.in_(asset_ids),
                    )
                )
            ).all()
            assets_by_id = {aid: (code, name) for aid, code, name in rows}

        users_by_id: dict[UUID, str] = {}
        if user_ids:
            u_rows = (
                await self.session.execute(
                    select(User.id, User.full_name, User.email).where(
                        User.organization_id == organization_id,
                        User.id.in_(user_ids),
                    )
                )
            ).all()
            users_by_id = {uid: (full_name or email) for uid, full_name, email in u_rows}

        teams_by_id: dict[UUID, str] = {}
        if team_ids:
            t_rows = (
                await self.session.execute(
                    select(Team.id, Team.name).where(
                        Team.organization_id == organization_id,
                        Team.id.in_(team_ids),
                    )
                )
            ).all()
            teams_by_id = {row[0]: row[1] for row in t_rows}

        return assets_by_id, users_by_id, teams_by_id

    @classmethod
    def _apply_display_maps_to_summary(
        cls,
        wo: WorkOrder,
        summary: WorkOrderSummaryOut,
        assets_by_id: dict[UUID, tuple[str | None, str]],
        users_by_id: dict[UUID, str],
        teams_by_id: dict[UUID, str],
    ) -> WorkOrderSummaryOut:
        asset_info = assets_by_id.get(wo.asset_id)
        if asset_info is not None:
            summary.asset_code, summary.asset_name = asset_info
        active = cls._active_assignment(wo)
        if active is not None:
            if active.user_id is not None:
                summary.assignee_name = users_by_id.get(active.user_id)
            elif active.team_id is not None:
                summary.assignee_name = teams_by_id.get(active.team_id)
        return summary

    async def list_work_orders(
        self,
        *,
        user: User,
        status: WorkOrderStatus | None = None,
        statuses: list[WorkOrderStatus] | None = None,
        priority: WorkOrderPriority | None = None,
        work_type: WorkType | None = None,
        source_type: WorkOrderSourceType | None = None,
        asset_id: UUID | None = None,
        location_id: UUID | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        assignee_type: str | None = None,
        pm_occurrence_id: UUID | None = None,
        pm_schedule_id: UUID | None = None,
        due_from: datetime | None = None,
        due_to: datetime | None = None,
        created_from: datetime | None = None,
        created_to: datetime | None = None,
        search: str | None = None,
        sort_by: Literal[
            "due_at",
            "created_at",
            "work_order_number",
            "priority",
            "status",
            "title",
            "source_type",
        ] = "due_at",
        sort_dir: Literal["asc", "desc"] = "asc",
        page: int = 1,
        page_size: int = 25,
    ) -> PaginatedWorkOrderListResponse:
        """List Work Orders visible to the authenticated user."""
        if user.organization_id is None:
            return PaginatedWorkOrderListResponse(items=[], total=0, page=page, page_size=page_size)

        has_scoped_view, scoped_location_ids, user_team_ids = await self._resolve_user_scope(user)
        items, total = await self.repo.list_work_orders(
            organization_id=user.organization_id,
            status=status,
            statuses=statuses,
            priority=priority,
            work_type=work_type,
            source_type=source_type,
            asset_id=asset_id,
            location_id=location_id,
            assignee_user_id=assignee_user_id,
            assignee_team_id=assignee_team_id,
            assignee_type=assignee_type,
            pm_occurrence_id=pm_occurrence_id,
            pm_schedule_id=pm_schedule_id,
            due_from=due_from,
            due_to=due_to,
            created_from=created_from,
            created_to=created_to,
            search=search,
            scoped_location_ids=scoped_location_ids,
            assigned_only_user_id=None if has_scoped_view else user.id,
            assigned_only_team_ids=None if has_scoped_view else user_team_ids,
            sort_by=sort_by,
            sort_dir=sort_dir,
            page=page,
            page_size=page_size,
        )
        assets_by_id, users_by_id, teams_by_id = await self._load_display_maps(
            user.organization_id, items
        )
        summaries = [
            self._apply_display_maps_to_summary(
                wo, self._to_summary(wo), assets_by_id, users_by_id, teams_by_id
            )
            for wo in items
        ]
        return PaginatedWorkOrderListResponse(
            items=summaries,
            total=total,
            page=page,
            page_size=page_size,
        )

    async def get_work_order_detail(
        self,
        work_order_id: UUID,
        *,
        user: User,
    ) -> WorkOrderDetailOut:
        """Return full detail for one authorized Work Order (IDOR-safe 404)."""
        wo = await self._get_authorized_work_order(work_order_id, user=user)
        detail = self._to_detail(wo)
        assets_by_id, users_by_id, teams_by_id = await self._load_display_maps(
            wo.organization_id, [wo], include_actors=True
        )
        self._apply_display_maps_to_summary(wo, detail, assets_by_id, users_by_id, teams_by_id)
        for hist in detail.status_history:
            if hist.actor_user_id is not None:
                hist.actor_name = users_by_id.get(hist.actor_user_id)
        return detail

    # ── Centralized Lifecycle Transitions ────────────────────────────────────

    def _record_history(
        self,
        wo: WorkOrder,
        *,
        from_status: str,
        to_status: str,
        action: str,
        actor_user_id: UUID,
        reason: str | None = None,
    ) -> None:
        self.session.add(
            WorkOrderStatusHistory(
                work_order_id=wo.id,
                organization_id=wo.organization_id,
                from_status=from_status,
                to_status=to_status,
                action=action,
                actor_user_id=actor_user_id,
                reason=reason,
                correlation_id=wo.correlation_id,
                created_at=datetime.now(timezone.utc),
            )
        )

    async def approve_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        notes: str | None = None,
    ) -> WorkOrderDetailOut:
        """Approve a Work Order in OPEN or ASSIGNED state."""
        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
            require_assigned_if_unscoped=False,
        )
        if wo.status not in (WorkOrderStatus.OPEN.value, WorkOrderStatus.ASSIGNED.value):
            raise WorkOrderStateTransitionError(
                f"Cannot approve Work Order in status '{wo.status}'."
            )
        if wo.approved_at is not None:
            raise WorkOrderStateTransitionError("Work Order is already approved.")

        now = datetime.now(timezone.utc)
        wo.approved_at = now
        wo.approved_by_user_id = user.id
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=wo.status,
            to_status=wo.status,
            action="APPROVED",
            actor_user_id=user.id,
            reason=notes,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.approved.v1",
            previous_status=wo.status,
            actor=user,
            reason=notes,
            occurred_at=now,
            include_governance=True,
            include_assignee=True,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def assign_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        payload: WorkOrderAssignmentRequest,
    ) -> WorkOrderDetailOut:
        """Assign or reassign a Work Order to one primary USER or TEAM."""
        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
            require_assigned_if_unscoped=False,
        )
        if wo.status not in (
            WorkOrderStatus.OPEN.value,
            WorkOrderStatus.ASSIGNED.value,
            WorkOrderStatus.ON_HOLD.value,
        ):
            raise WorkOrderStateTransitionError(
                f"Cannot reassign Work Order in status '{wo.status}'."
            )

        await self._validate_live_assignee(
            organization_id=wo.organization_id,
            assignee_type=payload.assignee_type.value,
            user_id=payload.user_id,
            team_id=payload.team_id,
            for_pm_generation=False,
        )

        now = datetime.now(timezone.utc)
        prev_status = wo.status
        for existing in wo.assignments:
            if existing.is_active:
                existing.is_active = False
                existing.released_at = now
        await self.session.flush()

        self.session.add(
            WorkOrderAssignment(
                work_order_id=wo.id,
                organization_id=wo.organization_id,
                assignee_type=payload.assignee_type.value,
                user_id=payload.user_id,
                team_id=payload.team_id,
                is_active=True,
                assigned_by_user_id=user.id,
                assigned_at=now,
            )
        )
        if wo.status == WorkOrderStatus.OPEN.value:
            wo.status = WorkOrderStatus.ASSIGNED.value
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=prev_status,
            to_status=wo.status,
            action="ASSIGNED",
            actor_user_id=user.id,
            reason=payload.reason,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.assigned.v1",
            previous_status=prev_status,
            actor=user,
            reason=payload.reason,
            occurred_at=now,
            include_governance=True,
            include_assignee=True,
            override_assignee_type=payload.assignee_type.value,
            override_assignee_user_id=payload.user_id,
            override_assignee_team_id=payload.team_id,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def start_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        notes: str | None = None,
    ) -> WorkOrderDetailOut:
        """Transition an OPEN/ASSIGNED Work Order into IN_PROGRESS."""
        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
        )
        if wo.status not in (WorkOrderStatus.OPEN.value, WorkOrderStatus.ASSIGNED.value):
            raise WorkOrderStateTransitionError(
                f"Cannot start Work Order from status '{wo.status}'."
            )
        if wo.requires_approval and wo.approved_at is None:
            raise WorkOrderStateTransitionError(
                "Work Order requires approval before execution can start."
            )
        if self._active_assignment(wo) is None:
            raise WorkOrderStateTransitionError(
                "Work Order must have an active assignee before starting."
            )

        now = datetime.now(timezone.utc)
        prev_status = wo.status
        wo.status = WorkOrderStatus.IN_PROGRESS.value
        if wo.started_at is None:
            wo.started_at = now
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=prev_status,
            to_status=wo.status,
            action="STARTED",
            actor_user_id=user.id,
            reason=notes,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.started.v1",
            previous_status=prev_status,
            actor=user,
            reason=notes,
            occurred_at=now,
            include_governance=True,
            include_assignee=False,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def hold_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        reason: str,
    ) -> WorkOrderDetailOut:
        """Transition an IN_PROGRESS Work Order to ON_HOLD."""
        cleaned_reason = reason.strip()
        if not cleaned_reason:
            raise WorkOrderValidationError("A non-empty hold reason is required.")

        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
        )
        if wo.status != WorkOrderStatus.IN_PROGRESS.value:
            raise WorkOrderStateTransitionError(
                f"Only IN_PROGRESS Work Orders can be placed on hold (current: '{wo.status}')."
            )

        now = datetime.now(timezone.utc)
        wo.status = WorkOrderStatus.ON_HOLD.value
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=WorkOrderStatus.IN_PROGRESS.value,
            to_status=wo.status,
            action="HELD",
            actor_user_id=user.id,
            reason=cleaned_reason,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.held.v1",
            previous_status=WorkOrderStatus.IN_PROGRESS.value,
            actor=user,
            reason=cleaned_reason,
            occurred_at=now,
            include_governance=True,
            include_assignee=False,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def resume_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        notes: str | None = None,
    ) -> WorkOrderDetailOut:
        """Resume an ON_HOLD Work Order back into IN_PROGRESS."""
        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
        )
        if wo.status != WorkOrderStatus.ON_HOLD.value:
            raise WorkOrderStateTransitionError(
                f"Only ON_HOLD Work Orders can be resumed (current: '{wo.status}')."
            )

        now = datetime.now(timezone.utc)
        wo.status = WorkOrderStatus.IN_PROGRESS.value
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=WorkOrderStatus.ON_HOLD.value,
            to_status=wo.status,
            action="RESUMED",
            actor_user_id=user.id,
            reason=notes,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.resumed.v1",
            previous_status=WorkOrderStatus.ON_HOLD.value,
            actor=user,
            reason=notes,
            occurred_at=now,
            include_governance=True,
            include_assignee=False,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def complete_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        notes: str | None = None,
    ) -> WorkOrderDetailOut:
        """Mark an IN_PROGRESS Work Order as COMPLETED.

        Explicitly does NOT emit a PM recurrence advancement event: PM recurrence advances
        only at VERIFIED (when ``requires_verification = TRUE``) or CLOSED (when
        ``requires_verification = FALSE``).
        """
        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
        )
        if wo.status != WorkOrderStatus.IN_PROGRESS.value:
            raise WorkOrderStateTransitionError(
                f"Only IN_PROGRESS Work Orders can be completed (current: '{wo.status}')."
            )

        now = datetime.now(timezone.utc)
        if wo.checklist is not None:
            from app.core.exceptions import AuthorizationError
            from app.modules.work_orders.services.execution_service import (
                WorkOrderExecutionService,
            )

            _, _, user_team_ids = await self._resolve_user_scope(user)
            has_override = await self._has_execution_override(user)
            if not has_override and not self._is_user_assigned(
                wo, user_id=user.id, user_team_ids=user_team_ids
            ):
                raise AuthorizationError(
                    "Only the directly assigned technician or an active member of the assigned "
                    "team may complete a checklist-backed Work Order."
                )
            await WorkOrderExecutionService(self.session).validate_and_mark_submitted(
                wo,
                user=user,
                now=now,
            )

        wo.status = WorkOrderStatus.COMPLETED.value
        wo.completed_at = now
        wo.completion_notes = notes
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=WorkOrderStatus.IN_PROGRESS.value,
            to_status=wo.status,
            action="COMPLETED",
            actor_user_id=user.id,
            reason=notes,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.completed.v1",
            previous_status=WorkOrderStatus.IN_PROGRESS.value,
            actor=user,
            reason=notes,
            occurred_at=now,
            include_governance=True,
            include_assignee=False,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def verify_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        notes: str | None = None,
    ) -> WorkOrderDetailOut:
        """Verify a COMPLETED Work Order when ``requires_verification = TRUE``.

        Emits ``work_order.pm_verified.v1`` in ``core.outbox_events`` atomically for
        PM-origin Work Orders so PM Scheduler advances recurrence from ``verified_at``.
        """
        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
            require_assigned_if_unscoped=False,
        )
        if not wo.requires_verification:
            raise WorkOrderStateTransitionError(
                "Work Order does not require verification; close it directly instead."
            )
        if wo.status != WorkOrderStatus.COMPLETED.value:
            raise WorkOrderStateTransitionError(
                f"Only COMPLETED Work Orders can be verified (current: '{wo.status}')."
            )

        now = datetime.now(timezone.utc)
        wo.status = WorkOrderStatus.VERIFIED.value
        wo.verified_at = now
        wo.verification_notes = notes
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=WorkOrderStatus.COMPLETED.value,
            to_status=wo.status,
            action="VERIFIED",
            actor_user_id=user.id,
            reason=notes,
        )
        self._enqueue_pm_verified_event(
            wo,
            actor_user_id=user.id,
            correlation_id=wo.correlation_id,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.verified.v1",
            previous_status=WorkOrderStatus.COMPLETED.value,
            actor=user,
            reason=notes,
            occurred_at=now,
            include_governance=True,
            include_assignee=True,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def close_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        notes: str | None = None,
    ) -> WorkOrderDetailOut:
        """Close a Work Order.

        - If ``requires_verification = TRUE``: requires ``status = VERIFIED`` and does NOT
          emit ``work_order.pm_closed.v1`` (recurrence already advanced on ``VERIFIED``).
        - If ``requires_verification = FALSE``: requires ``status = COMPLETED`` and emits
          ``work_order.pm_closed.v1`` atomically so PM Scheduler advances recurrence from
          ``closed_at``.
        """
        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
            require_assigned_if_unscoped=False,
        )
        if wo.requires_verification:
            if wo.status != WorkOrderStatus.VERIFIED.value:
                raise WorkOrderStateTransitionError(
                    "Work Order requires verification before closing "
                    f"(current status: '{wo.status}')."
                )
        elif wo.status != WorkOrderStatus.COMPLETED.value:
            raise WorkOrderStateTransitionError(
                f"Only COMPLETED Work Orders can be closed (current status: '{wo.status}')."
            )

        now = datetime.now(timezone.utc)
        prev_status = wo.status
        wo.status = WorkOrderStatus.CLOSED.value
        wo.closed_at = now
        wo.closure_notes = notes
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=prev_status,
            to_status=wo.status,
            action="CLOSED",
            actor_user_id=user.id,
            reason=notes,
        )
        if not wo.requires_verification:
            self._enqueue_pm_closed_event(
                wo,
                actor_user_id=user.id,
                correlation_id=wo.correlation_id,
            )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.closed.v1",
            previous_status=prev_status,
            actor=user,
            reason=notes,
            occurred_at=now,
            include_governance=True,
            include_assignee=True,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    async def cancel_work_order(
        self,
        work_order_id: UUID,
        *,
        user: User,
        reason: str,
    ) -> WorkOrderDetailOut:
        """Cancel an open/active Work Order and emit ``work_order.pm_cancelled.v1``."""
        cleaned_reason = reason.strip()
        if not cleaned_reason:
            raise WorkOrderValidationError("A non-empty cancellation reason is required.")

        wo = await self._get_authorized_work_order(
            work_order_id,
            user=user,
            for_update=True,
            require_assigned_if_unscoped=False,
        )
        if wo.status not in (
            WorkOrderStatus.OPEN.value,
            WorkOrderStatus.ASSIGNED.value,
            WorkOrderStatus.IN_PROGRESS.value,
            WorkOrderStatus.ON_HOLD.value,
        ):
            raise WorkOrderStateTransitionError(
                f"Cannot cancel Work Order in terminal or completed status '{wo.status}'."
            )

        now = datetime.now(timezone.utc)
        prev_status = wo.status
        wo.status = WorkOrderStatus.CANCELLED.value
        wo.cancelled_at = now
        wo.cancellation_reason = cleaned_reason
        wo.updated_by_user_id = user.id
        wo.updated_at = now
        self._record_history(
            wo,
            from_status=prev_status,
            to_status=wo.status,
            action="CANCELLED",
            actor_user_id=user.id,
            reason=cleaned_reason,
        )
        self._enqueue_pm_cancelled_event(
            wo,
            actor_user_id=user.id,
            correlation_id=wo.correlation_id,
        )
        await self._enqueue_lifecycle_notification(
            wo,
            event_type="work_order.cancelled.v1",
            previous_status=prev_status,
            actor=user,
            reason=cleaned_reason,
            occurred_at=now,
            include_governance=True,
            include_assignee=True,
        )
        await self.session.commit()
        refreshed = await self.repo.get_by_id(
            wo.id, organization_id=wo.organization_id, include_details=True
        )
        assert refreshed is not None
        return self._to_detail(refreshed)

    # ── Internal PM Reconciliation Lookup ────────────────────────────────────

    async def lookup_for_pm_occurrence(
        self,
        *,
        organization_id: UUID,
        pm_occurrence_id: UUID,
    ) -> InternalPmWorkOrderLookupResponse:
        """Return authoritative Core Work Order state for a PM occurrence (reconciliation)."""
        wo = await self.repo.get_by_pm_occurrence_id(
            organization_id=organization_id,
            pm_occurrence_id=pm_occurrence_id,
            include_details=True,
        )
        if wo is None or wo.origin is None:
            return InternalPmWorkOrderLookupResponse(found=False)

        milestone: Literal["NONE", "VERIFIED", "CLOSED"] = "NONE"
        if wo.requires_verification and wo.verified_at is not None:
            milestone = "VERIFIED"
        elif not wo.requires_verification and wo.closed_at is not None:
            milestone = "CLOSED"

        return InternalPmWorkOrderLookupResponse(
            found=True,
            work_order_id=wo.id,
            work_order_number=wo.work_order_number,
            status=WorkOrderStatus(wo.status),
            requires_verification=wo.requires_verification,
            verified_at=wo.verified_at,
            closed_at=wo.closed_at,
            cancelled_at=wo.cancelled_at,
            cancellation_reason=wo.cancellation_reason,
            idempotency_key=wo.origin.idempotency_key,
            created_at=wo.created_at,
            qualifying_milestone_reached=milestone,
        )
