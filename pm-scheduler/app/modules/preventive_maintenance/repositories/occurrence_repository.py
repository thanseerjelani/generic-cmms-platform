"""Repository layer for PM Phase 3 Occurrences, Skipped Cycles, Outbox & Calendar queries.

Strictly queries ONLY schema ``pm`` tables and enforces organization, assignee visibility,
and Core-provided location/asset scope filters.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import and_, exists, func, or_, select, text, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    OccurrenceStatus,
    OutboxStatus,
    ScheduleStatus,
)
from app.modules.preventive_maintenance.models.assignment import PmSchedule, ScheduleCheckpointRule
from app.modules.preventive_maintenance.models.occurrence import (
    OccurrenceCheckpointRule,
    PmOutboxEvent,
    ScheduleOccurrence,
    ScheduleSkippedCycle,
)


class PmOccurrenceRepository:
    """Persistence and scoped query operations for PM occurrences and evaluator state."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── Evaluator Claiming & Locking ──────────────────────────────────────────

    async def claim_due_schedules(
        self,
        *,
        evaluation_at: datetime,
        batch_size: int = 50,
    ) -> list[PmSchedule]:
        """Claim up to ``batch_size`` due ACTIVE schedules using ``FOR UPDATE SKIP LOCKED``."""
        stmt = (
            select(PmSchedule)
            .where(
                PmSchedule.status == ScheduleStatus.ACTIVE.value,
                PmSchedule.next_evaluation_due_at.is_not(None),
                PmSchedule.next_evaluation_due_at <= evaluation_at,
            )
            .order_by(PmSchedule.next_evaluation_due_at.asc(), PmSchedule.id.asc())
            .limit(batch_size)
            .with_for_update(skip_locked=True)
            .options(selectinload(PmSchedule.checkpoint_rules))
            .execution_options(populate_existing=True)
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_schedule_for_update(self, schedule_id: UUID) -> PmSchedule | None:
        """Lock a single PM Schedule row ``FOR UPDATE`` with its checkpoint rules."""
        stmt = (
            select(PmSchedule)
            .where(PmSchedule.id == schedule_id)
            .with_for_update()
            .options(selectinload(PmSchedule.checkpoint_rules))
            .execution_options(populate_existing=True)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_organization_working_days(self, organization_id: UUID) -> set[int]:
        """Return configured ISO weekdays (1=Mon..7=Sun) for an organization, defaulting to Mon-Fri."""
        try:
            stmt = text(
                "SELECT working_days FROM core.organization_settings WHERE organization_id = :org_id"
            )
            row = (await self.session.execute(stmt, {"org_id": organization_id})).scalar_one_or_none()
            if isinstance(row, list):
                valid = {int(d) for d in row if isinstance(d, int) and 1 <= d <= 7}
                if valid:
                    return valid
        except SQLAlchemyError:
            pass
        return {1, 2, 3, 4, 5}

    async def get_open_rule_ids_for_schedule(self, schedule_id: UUID) -> set[UUID]:
        """Return schedule_checkpoint_rule_ids that currently belong to an open occurrence."""
        stmt = select(OccurrenceCheckpointRule.schedule_checkpoint_rule_id).where(
            OccurrenceCheckpointRule.pm_schedule_id == schedule_id,
            OccurrenceCheckpointRule.is_open.is_(True),
        )
        return set((await self.session.execute(stmt)).scalars().all())

    async def get_open_rule_cycles_for_schedule(
        self, schedule_id: UUID
    ) -> set[tuple[UUID, datetime]]:
        """Return ``(schedule_checkpoint_rule_id, rule_due_at)`` pairs currently open."""
        stmt = select(
            OccurrenceCheckpointRule.schedule_checkpoint_rule_id,
            OccurrenceCheckpointRule.rule_due_at,
        ).where(
            OccurrenceCheckpointRule.pm_schedule_id == schedule_id,
            OccurrenceCheckpointRule.is_open.is_(True),
        )
        rows = (await self.session.execute(stmt)).all()
        return {
            (
                rule_id,
                due_at.replace(tzinfo=timezone.utc)
                if due_at.tzinfo is None
                else due_at.astimezone(timezone.utc),
            )
            for rule_id, due_at in rows
        }

    async def get_open_rule_ids_for_schedules(self, schedule_ids: list[UUID]) -> set[UUID]:
        """Return open schedule_checkpoint_rule_ids across a set of schedules."""
        if not schedule_ids:
            return set()
        stmt = select(OccurrenceCheckpointRule.schedule_checkpoint_rule_id).where(
            OccurrenceCheckpointRule.pm_schedule_id.in_(schedule_ids),
            OccurrenceCheckpointRule.is_open.is_(True),
        )
        return set((await self.session.execute(stmt)).scalars().all())

    async def get_occurrence_by_id_internal(
        self,
        occurrence_id: UUID,
    ) -> ScheduleOccurrence | None:
        """Load an occurrence with its membership rules (internal domain use only)."""
        stmt = (
            select(ScheduleOccurrence)
            .where(ScheduleOccurrence.id == occurrence_id)
            .options(selectinload(ScheduleOccurrence.checkpoint_rules))
            .execution_options(populate_existing=True)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    # ── Legacy Location Snapshot Backfill Helpers ─────────────────────────────

    async def get_legacy_null_location_asset_ids(
        self,
        organization_id: UUID,
        *,
        limit: int = 500,
    ) -> list[UUID]:
        """Return distinct asset_ids of org schedules/occurrences missing location_id_snapshot."""
        sched_stmt = (
            select(PmSchedule.asset_id)
            .where(
                PmSchedule.organization_id == organization_id,
                PmSchedule.location_id_snapshot.is_(None),
            )
            .distinct()
            .limit(limit)
        )
        occ_stmt = (
            select(ScheduleOccurrence.asset_id)
            .where(
                ScheduleOccurrence.organization_id == organization_id,
                ScheduleOccurrence.location_id_snapshot.is_(None),
            )
            .distinct()
            .limit(limit)
        )
        sched_assets = list((await self.session.execute(sched_stmt)).scalars().all())
        occ_assets = list((await self.session.execute(occ_stmt)).scalars().all())
        return list(dict.fromkeys([*sched_assets, *occ_assets]))[:limit]

    async def backfill_location_snapshots(
        self,
        organization_id: UUID,
        asset_location_map: dict[UUID, UUID | None],
    ) -> int:
        """Idempotently populate NULL location_id_snapshot on org schedules & occurrences."""
        updated_total = 0
        for asset_id, loc_id in asset_location_map.items():
            if loc_id is None:
                continue
            res_s: Any = await self.session.execute(
                update(PmSchedule)
                .where(
                    PmSchedule.organization_id == organization_id,
                    PmSchedule.asset_id == asset_id,
                    PmSchedule.location_id_snapshot.is_(None),
                )
                .values(location_id_snapshot=loc_id)
            )
            res_o: Any = await self.session.execute(
                update(ScheduleOccurrence)
                .where(
                    ScheduleOccurrence.organization_id == organization_id,
                    ScheduleOccurrence.asset_id == asset_id,
                    ScheduleOccurrence.location_id_snapshot.is_(None),
                )
                .values(location_id_snapshot=loc_id)
            )
            updated_total += int(getattr(res_s, "rowcount", 0)) + int(
                getattr(res_o, "rowcount", 0)
            )
        return updated_total

    # ── Scoped Occurrence Queries ─────────────────────────────────────────────

    def _apply_occurrence_scope(
        self,
        stmt: Any,
        *,
        organization_id: UUID,
        visibility_scope: str,
        caller_user_id: UUID,
        caller_team_ids: list[UUID],
        accessible_asset_ids: list[UUID] | None,
    ) -> Any:
        stmt = stmt.where(ScheduleOccurrence.organization_id == organization_id)
        if visibility_scope == "ASSIGNED_ONLY":
            conditions = [
                and_(
                    ScheduleOccurrence.assignee_type == AssigneeType.TECHNICIAN.value,
                    ScheduleOccurrence.assignee_user_id == caller_user_id,
                )
            ]
            if caller_team_ids:
                conditions.append(
                    and_(
                        ScheduleOccurrence.assignee_type == AssigneeType.TEAM.value,
                        ScheduleOccurrence.assignee_team_id.in_(caller_team_ids),
                    )
                )
            stmt = stmt.where(or_(*conditions))
        if accessible_asset_ids is not None:
            if not accessible_asset_ids:
                return stmt.where(ScheduleOccurrence.id.is_(None))
            stmt = stmt.where(ScheduleOccurrence.asset_id.in_(accessible_asset_ids))
        return stmt

    async def get_occurrence_by_id(
        self,
        organization_id: UUID,
        occurrence_id: UUID,
    ) -> ScheduleOccurrence | None:
        """Fetch one occurrence with its immutable checkpoint rules scoped to organization."""
        stmt = (
            select(ScheduleOccurrence)
            .where(
                ScheduleOccurrence.id == occurrence_id,
                ScheduleOccurrence.organization_id == organization_id,
            )
            .options(selectinload(ScheduleOccurrence.checkpoint_rules))
            .execution_options(populate_existing=True)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_occurrences(
        self,
        organization_id: UUID,
        *,
        now_utc: datetime,
        from_due_at: datetime | None = None,
        to_due_at: datetime | None = None,
        asset_id: UUID | None = None,
        matching_location_ids: list[UUID] | None = None,
        assignment_batch_id: UUID | None = None,
        pm_schedule_id: UUID | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        status: OccurrenceStatus | None = None,
        overdue_only: bool = False,
        visibility_scope: str = "ORG_SCOPED",
        caller_user_id: UUID,
        caller_team_ids: list[UUID],
        accessible_asset_ids: list[UUID] | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> tuple[list[ScheduleOccurrence], int]:
        """List occurrences with server-side filters, pagination, and authorization scope."""
        base_stmt = self._apply_occurrence_scope(
            select(ScheduleOccurrence),
            organization_id=organization_id,
            visibility_scope=visibility_scope,
            caller_user_id=caller_user_id,
            caller_team_ids=caller_team_ids,
            accessible_asset_ids=accessible_asset_ids,
        )
        if from_due_at is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.due_at >= from_due_at)
        if to_due_at is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.due_at <= to_due_at)
        if asset_id is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.asset_id == asset_id)
        if matching_location_ids is not None:
            if not matching_location_ids:
                return [], 0
            base_stmt = base_stmt.where(
                ScheduleOccurrence.location_id_snapshot.in_(matching_location_ids)
            )
        if assignment_batch_id is not None:
            base_stmt = base_stmt.where(
                ScheduleOccurrence.assignment_batch_id == assignment_batch_id
            )
        if pm_schedule_id is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.pm_schedule_id == pm_schedule_id)
        if assignee_type is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.assignee_type == assignee_type.value)
        if assignee_user_id is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.assignee_user_id == assignee_user_id)
        if assignee_team_id is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.assignee_team_id == assignee_team_id)
        if status is not None:
            base_stmt = base_stmt.where(ScheduleOccurrence.status == status.value)
        if overdue_only:
            base_stmt = base_stmt.where(
                ScheduleOccurrence.is_open.is_(True),
                ScheduleOccurrence.due_at < now_utc,
            )

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())
        if total == 0:
            return [], 0

        stmt = (
            base_stmt.options(selectinload(ScheduleOccurrence.checkpoint_rules))
            .order_by(ScheduleOccurrence.due_at.asc(), ScheduleOccurrence.created_at.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = list((await self.session.execute(stmt)).scalars().all())
        return rows, total

    async def list_calendar_occurrences_in_range(
        self,
        organization_id: UUID,
        *,
        from_at: datetime,
        to_at: datetime,
        asset_id: UUID | None = None,
        matching_location_ids: list[UUID] | None = None,
        assignment_batch_id: UUID | None = None,
        pm_schedule_id: UUID | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        status: OccurrenceStatus | None = None,
        visibility_scope: str = "ORG_SCOPED",
        caller_user_id: UUID,
        caller_team_ids: list[UUID],
        accessible_asset_ids: list[UUID] | None = None,
    ) -> list[ScheduleOccurrence]:
        """Fetch all persisted occurrences within [from_at, to_at] matching filters & scope."""
        stmt = self._apply_occurrence_scope(
            select(ScheduleOccurrence),
            organization_id=organization_id,
            visibility_scope=visibility_scope,
            caller_user_id=caller_user_id,
            caller_team_ids=caller_team_ids,
            accessible_asset_ids=accessible_asset_ids,
        ).where(
            ScheduleOccurrence.due_at >= from_at,
            ScheduleOccurrence.due_at <= to_at,
        )
        if asset_id is not None:
            stmt = stmt.where(ScheduleOccurrence.asset_id == asset_id)
        if matching_location_ids is not None:
            if not matching_location_ids:
                return []
            stmt = stmt.where(ScheduleOccurrence.location_id_snapshot.in_(matching_location_ids))
        if assignment_batch_id is not None:
            stmt = stmt.where(ScheduleOccurrence.assignment_batch_id == assignment_batch_id)
        if pm_schedule_id is not None:
            stmt = stmt.where(ScheduleOccurrence.pm_schedule_id == pm_schedule_id)
        if assignee_type is not None:
            stmt = stmt.where(ScheduleOccurrence.assignee_type == assignee_type.value)
        if assignee_user_id is not None:
            stmt = stmt.where(ScheduleOccurrence.assignee_user_id == assignee_user_id)
        if assignee_team_id is not None:
            stmt = stmt.where(ScheduleOccurrence.assignee_team_id == assignee_team_id)
        if status is not None:
            stmt = stmt.where(ScheduleOccurrence.status == status.value)

        stmt = stmt.options(selectinload(ScheduleOccurrence.checkpoint_rules)).order_by(
            ScheduleOccurrence.due_at.asc(), ScheduleOccurrence.id.asc()
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def list_calendar_active_rules_in_range(
        self,
        organization_id: UUID,
        *,
        from_at: datetime,
        to_at: datetime,
        asset_id: UUID | None = None,
        matching_location_ids: list[UUID] | None = None,
        assignment_batch_id: UUID | None = None,
        pm_schedule_id: UUID | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        visibility_scope: str = "ORG_SCOPED",
        caller_user_id: UUID,
        caller_team_ids: list[UUID],
        accessible_asset_ids: list[UUID] | None = None,
    ) -> list[tuple[PmSchedule, ScheduleCheckpointRule]]:
        """Fetch active schedule rules whose due anchor starts at or before ``to_at``
        so the calendar can project recurring dates across ``[from_at, to_at]``."""
        _ = from_at
        stmt = (
            select(PmSchedule, ScheduleCheckpointRule)
            .join(
                ScheduleCheckpointRule,
                ScheduleCheckpointRule.pm_schedule_id == PmSchedule.id,
            )
            .where(
                PmSchedule.organization_id == organization_id,
                PmSchedule.status == ScheduleStatus.ACTIVE.value,
                ScheduleCheckpointRule.is_active.is_(True),
                ScheduleCheckpointRule.next_due_at.is_not(None),
                ScheduleCheckpointRule.next_due_at <= to_at,
            )
        )
        if visibility_scope == "ASSIGNED_ONLY":
            conditions = [
                and_(
                    PmSchedule.assignee_type == AssigneeType.TECHNICIAN.value,
                    PmSchedule.assignee_user_id == caller_user_id,
                )
            ]
            if caller_team_ids:
                conditions.append(
                    and_(
                        PmSchedule.assignee_type == AssigneeType.TEAM.value,
                        PmSchedule.assignee_team_id.in_(caller_team_ids),
                    )
                )
            stmt = stmt.where(or_(*conditions))
        if accessible_asset_ids is not None:
            if not accessible_asset_ids:
                return []
            stmt = stmt.where(PmSchedule.asset_id.in_(accessible_asset_ids))
        if asset_id is not None:
            stmt = stmt.where(PmSchedule.asset_id == asset_id)
        if matching_location_ids is not None:
            if not matching_location_ids:
                return []
            stmt = stmt.where(PmSchedule.location_id_snapshot.in_(matching_location_ids))
        if assignment_batch_id is not None:
            stmt = stmt.where(PmSchedule.assignment_batch_id == assignment_batch_id)
        if pm_schedule_id is not None:
            stmt = stmt.where(PmSchedule.id == pm_schedule_id)
        if assignee_type is not None:
            stmt = stmt.where(PmSchedule.assignee_type == assignee_type.value)
        if assignee_user_id is not None:
            stmt = stmt.where(PmSchedule.assignee_user_id == assignee_user_id)
        if assignee_team_id is not None:
            stmt = stmt.where(PmSchedule.assignee_team_id == assignee_team_id)

        stmt = stmt.order_by(
            ScheduleCheckpointRule.next_due_at.asc(),
            PmSchedule.id.asc(),
            ScheduleCheckpointRule.display_order.asc(),
        )
        rows = (await self.session.execute(stmt)).all()
        return [(sched, rule) for sched, rule in rows]

    async def get_evaluator_diagnostics(
        self,
        organization_id: UUID,
        *,
        now_utc: datetime,
        accessible_asset_ids: list[UUID] | None = None,
    ) -> dict[str, Any]:
        """Return persisted scheduler health & backlog counts scoped to organization/assets."""
        sched_filter = [PmSchedule.organization_id == organization_id]
        occ_filter = [ScheduleOccurrence.organization_id == organization_id]
        if accessible_asset_ids is not None:
            if not accessible_asset_ids:
                return {
                    "active_schedule_count": 0,
                    "paused_schedule_count": 0,
                    "due_now_schedule_count": 0,
                    "open_occurrence_count": 0,
                    "overdue_open_occurrence_count": 0,
                    "pending_outbox_event_count": 0,
                    "total_skipped_cycles": 0,
                    "last_evaluated_at": None,
                }
            sched_filter.append(PmSchedule.asset_id.in_(accessible_asset_ids))
            occ_filter.append(ScheduleOccurrence.asset_id.in_(accessible_asset_ids))

        active_count = int(
            (
                await self.session.execute(
                    select(func.count(PmSchedule.id)).where(
                        *sched_filter,
                        PmSchedule.status == ScheduleStatus.ACTIVE.value,
                    )
                )
            ).scalar_one()
        )
        paused_count = int(
            (
                await self.session.execute(
                    select(func.count(PmSchedule.id)).where(
                        *sched_filter,
                        PmSchedule.status == ScheduleStatus.PAUSED.value,
                    )
                )
            ).scalar_one()
        )
        due_now_count = int(
            (
                await self.session.execute(
                    select(func.count(PmSchedule.id)).where(
                        *sched_filter,
                        PmSchedule.status == ScheduleStatus.ACTIVE.value,
                        PmSchedule.next_evaluation_due_at.is_not(None),
                        PmSchedule.next_evaluation_due_at <= now_utc,
                    )
                )
            ).scalar_one()
        )
        open_occ_count = int(
            (
                await self.session.execute(
                    select(func.count(ScheduleOccurrence.id)).where(
                        *occ_filter,
                        ScheduleOccurrence.is_open.is_(True),
                    )
                )
            ).scalar_one()
        )
        overdue_occ_count = int(
            (
                await self.session.execute(
                    select(func.count(ScheduleOccurrence.id)).where(
                        *occ_filter,
                        ScheduleOccurrence.is_open.is_(True),
                        ScheduleOccurrence.due_at < now_utc,
                    )
                )
            ).scalar_one()
        )
        gen_requested_count = int(
            (
                await self.session.execute(
                    select(func.count(ScheduleOccurrence.id)).where(
                        *occ_filter,
                        ScheduleOccurrence.status == OccurrenceStatus.GENERATION_REQUESTED.value,
                    )
                )
            ).scalar_one()
        )
        gen_failed_count = int(
            (
                await self.session.execute(
                    select(func.count(ScheduleOccurrence.id)).where(
                        *occ_filter,
                        ScheduleOccurrence.status == OccurrenceStatus.GENERATION_FAILED.value,
                    )
                )
            ).scalar_one()
        )
        stale_cutoff = now_utc - timedelta(seconds=300)
        stale_gen_requested_count = int(
            (
                await self.session.execute(
                    select(func.count(ScheduleOccurrence.id)).where(
                        *occ_filter,
                        ScheduleOccurrence.status == OccurrenceStatus.GENERATION_REQUESTED.value,
                        func.coalesce(
                            ScheduleOccurrence.generation_requested_at,
                            ScheduleOccurrence.created_at,
                        )
                        <= stale_cutoff,
                    )
                )
            ).scalar_one()
        )
        held_subq = exists(
            select(OccurrenceCheckpointRule.id).where(
                OccurrenceCheckpointRule.occurrence_id == ScheduleOccurrence.id,
                OccurrenceCheckpointRule.is_open.is_(True),
            )
        )
        cancelled_held_count = int(
            (
                await self.session.execute(
                    select(func.count(ScheduleOccurrence.id)).where(
                        *occ_filter,
                        ScheduleOccurrence.status == OccurrenceStatus.CANCELLED.value,
                        held_subq,
                    )
                )
            ).scalar_one()
        )
        pending_outbox = int(
            (
                await self.session.execute(
                    select(func.count(PmOutboxEvent.id)).where(
                        PmOutboxEvent.organization_id == organization_id,
                        PmOutboxEvent.status == OutboxStatus.PENDING.value,
                    )
                )
            ).scalar_one()
        )
        skipped_total = int(
            (
                await self.session.execute(
                    select(func.coalesce(func.sum(ScheduleSkippedCycle.skipped_cycle_count), 0))
                    .join(PmSchedule, PmSchedule.id == ScheduleSkippedCycle.pm_schedule_id)
                    .where(*sched_filter)
                )
            ).scalar_one()
        )
        last_eval = (
            await self.session.execute(
                select(func.max(PmSchedule.last_evaluated_at)).where(*sched_filter)
            )
        ).scalar_one()

        return {
            "active_schedule_count": active_count,
            "paused_schedule_count": paused_count,
            "due_now_schedule_count": due_now_count,
            "open_occurrence_count": open_occ_count,
            "overdue_open_occurrence_count": overdue_occ_count,
            "generation_requested_count": gen_requested_count,
            "generation_failed_count": gen_failed_count,
            "stale_generation_requested_count": stale_gen_requested_count,
            "cancelled_held_count": cancelled_held_count,
            "pending_outbox_event_count": pending_outbox,
            "total_skipped_cycles": skipped_total,
            "last_evaluated_at": last_eval,
        }
