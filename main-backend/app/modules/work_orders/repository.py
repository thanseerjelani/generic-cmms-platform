"""Persistence repository for Core Work Orders (Phase 4 Vertical Slice)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.work_orders.enums import (
    WorkOrderPriority,
    WorkOrderSourceType,
    WorkOrderStatus,
    WorkType,
)
from app.modules.work_orders.models import (
    WorkOrder,
    WorkOrderAssignment,
    WorkOrderOrigin,
)


class WorkOrderRepository:
    """Dedicated SQLAlchemy query and persistence layer for Core Work Orders."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_id(
        self,
        work_order_id: UUID,
        *,
        organization_id: UUID,
        for_update: bool = False,
        include_details: bool = True,
    ) -> WorkOrder | None:
        """Fetch one Work Order strictly scoped by organization_id."""
        stmt: Select[tuple[WorkOrder]] = select(WorkOrder).where(
            WorkOrder.id == work_order_id,
            WorkOrder.organization_id == organization_id,
        )
        if include_details:
            stmt = stmt.options(
                selectinload(WorkOrder.origin),
                selectinload(WorkOrder.assignments),
                selectinload(WorkOrder.checklist),
                selectinload(WorkOrder.status_history),
            )
        if for_update:
            stmt = stmt.with_for_update()
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_by_pm_occurrence_id(
        self,
        *,
        organization_id: UUID,
        pm_occurrence_id: UUID,
        include_details: bool = True,
    ) -> WorkOrder | None:
        """Fetch a PM-origin Work Order by (organization_id, pm_occurrence_id)."""
        stmt: Select[tuple[WorkOrder]] = (
            select(WorkOrder)
            .join(WorkOrderOrigin, WorkOrderOrigin.work_order_id == WorkOrder.id)
            .where(
                WorkOrder.organization_id == organization_id,
                WorkOrderOrigin.organization_id == organization_id,
                WorkOrderOrigin.pm_occurrence_id == pm_occurrence_id,
            )
        )
        if include_details:
            stmt = stmt.options(
                selectinload(WorkOrder.origin),
                selectinload(WorkOrder.assignments),
                selectinload(WorkOrder.checklist),
                selectinload(WorkOrder.status_history),
            )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_by_idempotency_key(
        self,
        *,
        organization_id: UUID,
        idempotency_key: str,
        include_details: bool = True,
    ) -> WorkOrder | None:
        """Fetch a Work Order by (organization_id, origin.idempotency_key)."""
        stmt: Select[tuple[WorkOrder]] = (
            select(WorkOrder)
            .join(WorkOrderOrigin, WorkOrderOrigin.work_order_id == WorkOrder.id)
            .where(
                WorkOrder.organization_id == organization_id,
                WorkOrderOrigin.organization_id == organization_id,
                WorkOrderOrigin.idempotency_key == idempotency_key,
            )
        )
        if include_details:
            stmt = stmt.options(
                selectinload(WorkOrder.origin),
                selectinload(WorkOrder.assignments),
                selectinload(WorkOrder.checklist),
                selectinload(WorkOrder.status_history),
            )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_work_orders(
        self,
        *,
        organization_id: UUID,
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
        scoped_location_ids: set[UUID] | None = None,
        assigned_only_user_id: UUID | None = None,
        assigned_only_team_ids: set[UUID] | None = None,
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
    ) -> tuple[list[WorkOrder], int]:
        """List organization-scoped Work Orders with RBAC location/assignee scoping."""
        conditions = [WorkOrder.organization_id == organization_id]

        if status is not None:
            conditions.append(WorkOrder.status == status.value)
        if statuses:
            conditions.append(WorkOrder.status.in_([s.value for s in statuses]))
        if priority is not None:
            conditions.append(WorkOrder.priority == priority.value)
        if work_type is not None:
            conditions.append(WorkOrder.work_type == work_type.value)
        if source_type is not None:
            conditions.append(WorkOrder.source_type == source_type.value)
        if asset_id is not None:
            conditions.append(WorkOrder.asset_id == asset_id)
        if location_id is not None:
            conditions.append(WorkOrder.location_id == location_id)
        if assignee_user_id is not None:
            user_subq = (
                select(WorkOrderAssignment.work_order_id)
                .where(
                    WorkOrderAssignment.organization_id == organization_id,
                    WorkOrderAssignment.is_active.is_(True),
                    WorkOrderAssignment.assignee_type == "USER",
                    WorkOrderAssignment.user_id == assignee_user_id,
                )
                .scalar_subquery()
            )
            conditions.append(WorkOrder.id.in_(user_subq))
        if assignee_team_id is not None:
            team_subq = (
                select(WorkOrderAssignment.work_order_id)
                .where(
                    WorkOrderAssignment.organization_id == organization_id,
                    WorkOrderAssignment.is_active.is_(True),
                    WorkOrderAssignment.assignee_type == "TEAM",
                    WorkOrderAssignment.team_id == assignee_team_id,
                )
                .scalar_subquery()
            )
            conditions.append(WorkOrder.id.in_(team_subq))
        if assignee_type is not None:
            type_subq = (
                select(WorkOrderAssignment.work_order_id)
                .where(
                    WorkOrderAssignment.organization_id == organization_id,
                    WorkOrderAssignment.is_active.is_(True),
                    WorkOrderAssignment.assignee_type == assignee_type,
                )
                .scalar_subquery()
            )
            conditions.append(WorkOrder.id.in_(type_subq))
        if due_from is not None:
            conditions.append(WorkOrder.due_at >= due_from)
        if due_to is not None:
            conditions.append(WorkOrder.due_at <= due_to)
        if created_from is not None:
            conditions.append(WorkOrder.created_at >= created_from)
        if created_to is not None:
            conditions.append(WorkOrder.created_at <= created_to)
        if search:
            pattern = f"%{search.strip()}%"
            conditions.append(
                or_(
                    WorkOrder.work_order_number.ilike(pattern),
                    WorkOrder.title.ilike(pattern),
                )
            )
        if scoped_location_ids is not None:
            if not scoped_location_ids:
                return [], 0
            conditions.append(WorkOrder.location_id.in_(scoped_location_ids))

        if assigned_only_user_id is not None:
            team_ids = assigned_only_team_ids or set()
            assignment_match = [
                and_(
                    WorkOrderAssignment.assignee_type == "USER",
                    WorkOrderAssignment.user_id == assigned_only_user_id,
                )
            ]
            if team_ids:
                assignment_match.append(
                    and_(
                        WorkOrderAssignment.assignee_type == "TEAM",
                        WorkOrderAssignment.team_id.in_(team_ids),
                    )
                )
            assigned_subquery = (
                select(WorkOrderAssignment.work_order_id)
                .where(
                    WorkOrderAssignment.organization_id == organization_id,
                    WorkOrderAssignment.is_active.is_(True),
                    or_(*assignment_match),
                )
                .scalar_subquery()
            )
            conditions.append(WorkOrder.id.in_(assigned_subquery))

        origin_conditions = []
        if pm_occurrence_id is not None:
            origin_conditions.append(WorkOrderOrigin.pm_occurrence_id == pm_occurrence_id)
        if pm_schedule_id is not None:
            origin_conditions.append(WorkOrderOrigin.pm_schedule_id == pm_schedule_id)

        base_stmt = select(WorkOrder)
        count_stmt = select(func.count(WorkOrder.id))
        if origin_conditions:
            base_stmt = base_stmt.join(
                WorkOrderOrigin, WorkOrderOrigin.work_order_id == WorkOrder.id
            )
            count_stmt = count_stmt.join(
                WorkOrderOrigin, WorkOrderOrigin.work_order_id == WorkOrder.id
            )
            conditions.extend(origin_conditions)

        where_clause = and_(*conditions)
        total = int((await self.session.execute(count_stmt.where(where_clause))).scalar_one())
        if total == 0:
            return [], 0

        sort_col_map = {
            "due_at": WorkOrder.due_at,
            "created_at": WorkOrder.created_at,
            "work_order_number": WorkOrder.work_order_number,
            "priority": WorkOrder.priority,
            "status": WorkOrder.status,
            "title": WorkOrder.title,
            "source_type": WorkOrder.source_type,
        }
        sort_col = sort_col_map.get(sort_by, WorkOrder.due_at)
        primary_order = (
            sort_col.desc().nullslast() if sort_dir == "desc" else sort_col.asc().nullslast()
        )
        items_stmt = (
            base_stmt.where(where_clause)
            .options(
                selectinload(WorkOrder.origin),
                selectinload(WorkOrder.assignments),
            )
            .order_by(primary_order, WorkOrder.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        items = list((await self.session.execute(items_stmt)).scalars().all())
        return items, total
