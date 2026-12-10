"""Repository layer for PM Assignment Batches, Asset Schedules, and Checkpoint Rules.

Queries ONLY schema ``pm`` tables and enforces organization, assignee visibility,
and location-derived asset scope filters passed from Core authorization context.
"""

from __future__ import annotations

from datetime import date
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.preventive_maintenance.enums import AssigneeType, BatchStatus, ScheduleStatus
from app.modules.preventive_maintenance.models.assignment import (
    AssignmentBatch,
    AssignmentBatchAsset,
    AssignmentBatchCheckpointRule,
    PmSchedule,
    ScheduleCheckpointRule,
)


class PmAssignmentRepository:
    """Persistence operations for PM-owned assignment and schedule tables."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_batch_by_id(
        self,
        organization_id: UUID,
        batch_id: UUID,
        *,
        for_update: bool = False,
        with_children: bool = True,
    ) -> AssignmentBatch | None:
        """Fetch an Assignment Batch strictly scoped to ``organization_id``."""
        stmt = select(AssignmentBatch).where(
            AssignmentBatch.id == batch_id,
            AssignmentBatch.organization_id == organization_id,
        )
        if for_update:
            stmt = stmt.with_for_update()
        if with_children:
            stmt = stmt.options(
                selectinload(AssignmentBatch.checkpoint_rules),
                selectinload(AssignmentBatch.checklist_sources),
                selectinload(AssignmentBatch.batch_assets).noload(AssignmentBatchAsset.pm_schedule),
                selectinload(AssignmentBatch.schedules).selectinload(PmSchedule.checkpoint_rules),
            )
        stmt = stmt.execution_options(populate_existing=True)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_batches(
        self,
        organization_id: UUID,
        *,
        status: BatchStatus | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        search: str | None = None,
        visibility_scope: str = "ORG_SCOPED",
        caller_user_id: UUID | None = None,
        caller_team_ids: list[UUID] | None = None,
        accessible_asset_ids: list[UUID] | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> tuple[list[AssignmentBatch], int]:
        """List Assignment Batches with organization, assignee, and scope filters."""
        base_stmt = select(AssignmentBatch).where(
            AssignmentBatch.organization_id == organization_id
        )

        if visibility_scope == "ASSIGNED_ONLY" and caller_user_id is not None:
            team_ids = caller_team_ids or []
            conditions = [
                and_(
                    AssignmentBatch.assignee_type == AssigneeType.TECHNICIAN.value,
                    AssignmentBatch.assignee_user_id == caller_user_id,
                )
            ]
            if team_ids:
                conditions.append(
                    and_(
                        AssignmentBatch.assignee_type == AssigneeType.TEAM.value,
                        AssignmentBatch.assignee_team_id.in_(team_ids),
                    )
                )
            base_stmt = base_stmt.where(or_(*conditions))

        if accessible_asset_ids is not None:
            if not accessible_asset_ids:
                return [], 0
            asset_in_scope = (
                select(AssignmentBatchAsset.id)
                .where(
                    AssignmentBatchAsset.assignment_batch_id == AssignmentBatch.id,
                    AssignmentBatchAsset.asset_id.in_(accessible_asset_ids),
                )
                .exists()
            )
            base_stmt = base_stmt.where(asset_in_scope)

        if status is not None:
            base_stmt = base_stmt.where(AssignmentBatch.status == status.value)
        if assignee_type is not None:
            base_stmt = base_stmt.where(AssignmentBatch.assignee_type == assignee_type.value)
        if assignee_user_id is not None:
            base_stmt = base_stmt.where(AssignmentBatch.assignee_user_id == assignee_user_id)
        if assignee_team_id is not None:
            base_stmt = base_stmt.where(AssignmentBatch.assignee_team_id == assignee_team_id)
        if search:
            pattern = f"%{search.strip()}%"
            base_stmt = base_stmt.where(
                or_(
                    AssignmentBatch.name.ilike(pattern),
                    AssignmentBatch.batch_code.ilike(pattern),
                    AssignmentBatch.checklist_template_name_snapshot.ilike(pattern),
                )
            )

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            base_stmt.options(
                selectinload(AssignmentBatch.checkpoint_rules),
                selectinload(AssignmentBatch.checklist_sources),
                selectinload(AssignmentBatch.batch_assets),
            )
            .order_by(AssignmentBatch.created_at.desc())
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self.session.execute(items_stmt)).scalars().all())
        return items, total

    async def get_schedule_by_id(
        self,
        organization_id: UUID,
        schedule_id: UUID,
    ) -> PmSchedule | None:
        """Fetch an asset-level PM Schedule strictly scoped to ``organization_id``."""
        stmt = (
            select(PmSchedule)
            .where(
                PmSchedule.id == schedule_id,
                PmSchedule.organization_id == organization_id,
            )
            .options(selectinload(PmSchedule.checkpoint_rules))
            .execution_options(populate_existing=True)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_schedules(
        self,
        organization_id: UUID,
        *,
        asset_id: UUID | None = None,
        assignment_batch_id: UUID | None = None,
        assignee_type: AssigneeType | None = None,
        assignee_user_id: UUID | None = None,
        assignee_team_id: UUID | None = None,
        status: ScheduleStatus | None = None,
        effective_from: date | None = None,
        effective_to: date | None = None,
        visibility_scope: str = "ORG_SCOPED",
        caller_user_id: UUID | None = None,
        caller_team_ids: list[UUID] | None = None,
        accessible_asset_ids: list[UUID] | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> tuple[list[PmSchedule], int]:
        """List asset-level PM Schedules with organization, assignee, and scope filters."""
        base_stmt = select(PmSchedule).where(PmSchedule.organization_id == organization_id)

        if visibility_scope == "ASSIGNED_ONLY" and caller_user_id is not None:
            team_ids = caller_team_ids or []
            conditions = [
                and_(
                    PmSchedule.assignee_type == AssigneeType.TECHNICIAN.value,
                    PmSchedule.assignee_user_id == caller_user_id,
                )
            ]
            if team_ids:
                conditions.append(
                    and_(
                        PmSchedule.assignee_type == AssigneeType.TEAM.value,
                        PmSchedule.assignee_team_id.in_(team_ids),
                    )
                )
            base_stmt = base_stmt.where(or_(*conditions))

        if accessible_asset_ids is not None:
            if not accessible_asset_ids:
                return [], 0
            base_stmt = base_stmt.where(PmSchedule.asset_id.in_(accessible_asset_ids))

        if asset_id is not None:
            base_stmt = base_stmt.where(PmSchedule.asset_id == asset_id)
        if assignment_batch_id is not None:
            base_stmt = base_stmt.where(PmSchedule.assignment_batch_id == assignment_batch_id)
        if assignee_type is not None:
            base_stmt = base_stmt.where(PmSchedule.assignee_type == assignee_type.value)
        if assignee_user_id is not None:
            base_stmt = base_stmt.where(PmSchedule.assignee_user_id == assignee_user_id)
        if assignee_team_id is not None:
            base_stmt = base_stmt.where(PmSchedule.assignee_team_id == assignee_team_id)
        if status is not None:
            base_stmt = base_stmt.where(PmSchedule.status == status.value)
        if effective_from is not None:
            base_stmt = base_stmt.where(PmSchedule.effective_start_date >= effective_from)
        if effective_to is not None:
            base_stmt = base_stmt.where(PmSchedule.effective_start_date <= effective_to)

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            base_stmt.options(selectinload(PmSchedule.checkpoint_rules))
            .order_by(PmSchedule.created_at.desc())
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self.session.execute(items_stmt)).scalars().all())
        return items, total

    async def create_batch(self, batch: AssignmentBatch) -> AssignmentBatch:
        self.session.add(batch)
        await self.session.flush()
        return batch

    async def create_batch_asset(self, item: AssignmentBatchAsset) -> AssignmentBatchAsset:
        self.session.add(item)
        await self.session.flush()
        return item

    async def create_batch_checkpoint_rule(
        self, rule: AssignmentBatchCheckpointRule
    ) -> AssignmentBatchCheckpointRule:
        self.session.add(rule)
        await self.session.flush()
        return rule

    async def create_schedule(self, schedule: PmSchedule) -> PmSchedule:
        self.session.add(schedule)
        await self.session.flush()
        return schedule

    async def create_checkpoint_rule(
        self, rule: ScheduleCheckpointRule
    ) -> ScheduleCheckpointRule:
        self.session.add(rule)
        await self.session.flush()
        return rule
