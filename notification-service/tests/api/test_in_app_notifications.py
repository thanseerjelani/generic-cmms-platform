"""API and event-mapping tests for In-App Notifications."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import AuthenticatedNotificationUser, get_current_notification_user
from app.events.mapper import map_event_to_in_app_notifications
from app.events.schemas import EventEnvelope, parse_raw_event_payload
from app.modules.notifications.repository import NotificationRepository


@pytest.mark.asyncio
async def test_work_order_and_pm_events_map_and_persist_in_app_notifications(
    clean_notifications_tables: None,
    db_session: AsyncSession,
    client: AsyncClient,
) -> None:
    """Verify WO/PM events persist per-recipient in-app items and respect user scoping."""
    org_id = uuid4()
    admin_id = uuid4()
    manager_id = uuid4()
    tech_id = uuid4()
    wo_id = uuid4()
    asset_id = uuid4()
    batch_id = uuid4()

    now = datetime.now(timezone.utc)

    # 1. PM Assignment Activated -> Admin, Manager, Tech
    pm_raw = {
        "organization_id": str(org_id),
        "batch_id": str(batch_id),
        "batch_code": "PMB-000010",
        "batch_name": "Weekly CNC Check",
        "actor_user_id": str(manager_id),
        "actor_name": "Rita Manager",
        "assignee_type": "USER",
        "assignee_user_id": str(tech_id),
        "assignee_team_id": None,
        "assignee_name": "Abhishek Tech",
        "asset_count": 1,
        "asset_names": ["CNC Lathe 01"],
        "checkpoint_count": 4,
        "recipient_user_ids": [str(admin_id), str(tech_id)],
        "activated_at": now.isoformat(),
    }
    pm_event_id = uuid4()
    pm_payload = parse_raw_event_payload("pm.assignment.activated.v1", pm_raw)
    pm_env = EventEnvelope(
        event_id=pm_event_id,
        event_type="pm.assignment.activated.v1",
        event_version=1,
        occurred_at=now,
        producer="pm-scheduler",
        aggregate_type="pm_assignment_batch",
        aggregate_id=str(batch_id),
        organization_id=org_id,
        payload=pm_payload,
    )
    pm_in_app = map_event_to_in_app_notifications(pm_env)
    assert len(pm_in_app) == 2

    repo = NotificationRepository(db_session)
    await repo.record_inbox_and_jobs_atomic(
        event_id=pm_event_id,
        event_type="pm.assignment.activated.v1",
        event_version=1,
        producer="pm-scheduler",
        aggregate_type="pm_assignment_batch",
        aggregate_id=str(batch_id),
        payload=pm_raw,
        organization_id=org_id,
        occurred_at=now,
        status="PROCESSED",
        in_app_data=pm_in_app,
    )

    # 2. Work Order Completed -> Admin, Manager
    wo_raw = {
        "organization_id": str(org_id),
        "work_order_id": str(wo_id),
        "work_order_number": "WO-000042",
        "title": "Weekly CNC Check",
        "status": "COMPLETED",
        "previous_status": "IN_PROGRESS",
        "priority": "HIGH",
        "work_type": "PM",
        "source_type": "PM_OCCURRENCE",
        "asset_id": str(asset_id),
        "asset_name": "CNC Lathe 01",
        "asset_code": "LAT-01",
        "actor_user_id": str(tech_id),
        "actor_name": "Abhishek Tech",
        "assignee_type": "USER",
        "assignee_user_id": str(tech_id),
        "assignee_team_id": None,
        "assignee_name": "Abhishek Tech",
        "recipient_user_ids": [str(admin_id), str(manager_id)],
        "reason": "All checkpoints passed",
        "occurred_at": now.isoformat(),
    }
    wo_event_id = uuid4()
    wo_payload = parse_raw_event_payload("work_order.completed.v1", wo_raw)
    wo_env = EventEnvelope(
        event_id=wo_event_id,
        event_type="work_order.completed.v1",
        event_version=1,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="work_order",
        aggregate_id=str(wo_id),
        organization_id=org_id,
        payload=wo_payload,
    )
    wo_in_app = map_event_to_in_app_notifications(wo_env)
    assert len(wo_in_app) == 2

    await repo.record_inbox_and_jobs_atomic(
        event_id=wo_event_id,
        event_type="work_order.completed.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="work_order",
        aggregate_id=str(wo_id),
        payload=wo_raw,
        organization_id=org_id,
        occurred_at=now,
        status="PROCESSED",
        in_app_data=wo_in_app,
    )

    # Unauthenticated request rejected
    unauth_resp = await client.get("/api/v1/notifications")
    assert unauth_resp.status_code == 401

    # Admin sees 2 notifications (PM assignment + WO completed)
    test_app = client._transport.app  # type: ignore[attr-defined]
    test_app.dependency_overrides[get_current_notification_user] = (
        lambda: AuthenticatedNotificationUser(user_id=admin_id, organization_id=org_id)
    )
    try:
        count_resp = await client.get("/api/v1/notifications/unread-count")
        assert count_resp.status_code == 200
        assert count_resp.json()["unread_count"] == 2

        list_resp = await client.get("/api/v1/notifications")
        assert list_resp.status_code == 200
        body = list_resp.json()
        assert body["total"] == 2
        assert body["unread_count"] == 2
        first_id = body["items"][0]["id"]

        # Mark one as read
        read_resp = await client.patch(f"/api/v1/notifications/{first_id}/read")
        assert read_resp.status_code == 200
        assert read_resp.json()["is_read"] is True

        # Tech cannot mark Admin's notification as read (404)
        test_app.dependency_overrides[get_current_notification_user] = (
            lambda: AuthenticatedNotificationUser(user_id=tech_id, organization_id=org_id)
        )
        forbidden_resp = await client.patch(f"/api/v1/notifications/{first_id}/read")
        assert forbidden_resp.status_code == 404

        # Tech sees only 1 notification (PM assignment) and can mark all read
        tech_list = await client.get("/api/v1/notifications")
        assert tech_list.status_code == 200
        assert tech_list.json()["total"] == 1

        mark_all = await client.post("/api/v1/notifications/mark-all-read")
        assert mark_all.status_code == 200
        assert mark_all.json()["marked_count"] == 1

        tech_count = await client.get("/api/v1/notifications/unread-count")
        assert tech_count.json()["unread_count"] == 0
    finally:
        test_app.dependency_overrides.clear()
