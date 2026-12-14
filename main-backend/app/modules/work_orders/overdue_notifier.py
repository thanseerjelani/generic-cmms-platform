"""Daily idempotent scanner emitting ``work_order.overdue.v1`` outbox notifications."""

from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.events.models import OutboxEvent
from app.events.outbox import enqueue_outbox_event
from app.events.schemas import EventEnvelope, WorkOrderOverdueNotificationV1Payload
from app.modules.assets.models.asset import Asset
from app.modules.identity.models import Organization
from app.modules.users.recipient_resolver import resolve_assignee_user_ids
from app.modules.work_orders.enums import WorkOrderStatus
from app.modules.work_orders.models.work_order import WorkOrder

ACTIVE_OVERDUE_STATUSES: tuple[str, ...] = (
    WorkOrderStatus.OPEN.value,
    WorkOrderStatus.ASSIGNED.value,
    WorkOrderStatus.IN_PROGRESS.value,
    WorkOrderStatus.ON_HOLD.value,
)


async def scan_and_enqueue_overdue_work_orders(
    session: AsyncSession,
    *,
    now_utc: datetime | None = None,
) -> int:
    """Emit at most one ``work_order.overdue.v1`` per overdue active Work Order per UTC day."""
    now = now_utc or datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    overdue_wos = list(
        (
            await session.execute(
                select(WorkOrder)
                .options(selectinload(WorkOrder.assignments))
                .where(
                    WorkOrder.status.in_(ACTIVE_OVERDUE_STATUSES),
                    WorkOrder.due_at.is_not(None),
                    WorkOrder.due_at < now,
                )
            )
        )
        .scalars()
        .all()
    )
    if not overdue_wos:
        return 0

    org_ids = {wo.organization_id for wo in overdue_wos}
    org_tz_rows = (
        await session.execute(
            select(Organization.id, Organization.timezone).where(Organization.id.in_(org_ids))
        )
    ).all()
    org_zones: dict[object, ZoneInfo | timezone] = {}
    for org_id, tz_name in org_tz_rows:
        try:
            org_zones[org_id] = ZoneInfo(tz_name or "UTC")
        except ZoneInfoNotFoundError:
            org_zones[org_id] = timezone.utc

    # Only Work Orders whose due calendar date in the org timezone has strictly passed
    # (i.e. after 23:59:59 of their due day) are overdue.
    overdue_wos = [
        wo
        for wo in overdue_wos
        if wo.due_at is not None
        and (
            (
                wo.due_at.replace(tzinfo=timezone.utc)
                if wo.due_at.tzinfo is None
                else wo.due_at
            )
            .astimezone(org_zones.get(wo.organization_id, timezone.utc))
            .date()
            < now.astimezone(org_zones.get(wo.organization_id, timezone.utc)).date()
        )
    ]
    if not overdue_wos:
        return 0

    wo_ids_str = [str(wo.id) for wo in overdue_wos]
    already_notified_ids = set(
        (
            await session.execute(
                select(OutboxEvent.aggregate_id).where(
                    OutboxEvent.event_type == "work_order.overdue.v1",
                    OutboxEvent.aggregate_id.in_(wo_ids_str),
                    OutboxEvent.created_at >= today_start,
                )
            )
        )
        .scalars()
        .all()
    )

    enqueued = 0
    for wo in overdue_wos:
        if str(wo.id) in already_notified_ids or wo.due_at is None:
            continue
        active_assignment = next((a for a in wo.assignments if a.is_active), None)
        if active_assignment is None:
            continue

        recipients = await resolve_assignee_user_ids(
            session,
            wo.organization_id,
            assignee_type=active_assignment.assignee_type,
            user_id=active_assignment.user_id,
            team_id=active_assignment.team_id,
        )
        if not recipients:
            continue

        asset_row = (
            await session.execute(
                select(Asset.name, Asset.asset_code).where(Asset.id == wo.asset_id)
            )
        ).first()
        asset_name = asset_row[0] if asset_row else None
        asset_code = asset_row[1] if asset_row else None

        payload = WorkOrderOverdueNotificationV1Payload(
            organization_id=wo.organization_id,
            work_order_id=wo.id,
            work_order_number=wo.work_order_number,
            title=wo.title,
            status=wo.status,
            priority=wo.priority,
            asset_id=wo.asset_id,
            asset_name=asset_name,
            asset_code=asset_code,
            due_at=wo.due_at,
            recipient_user_ids=recipients,
            occurred_at=now,
        )
        enqueue_outbox_event(
            session,
            EventEnvelope(
                event_type="work_order.overdue.v1",
                event_version=1,
                producer="main-backend",
                aggregate_type="work_order",
                aggregate_id=str(wo.id),
                organization_id=wo.organization_id,
                correlation_id=wo.correlation_id,
                payload=payload,
            ),
        )
        enqueued += 1

    if enqueued > 0:
        await session.commit()
    return enqueued
