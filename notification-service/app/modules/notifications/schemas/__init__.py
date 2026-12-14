"""Pydantic response schemas for In-App Notifications API."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class InAppNotificationOut(BaseModel):
    """Single in-app notification item returned to the authenticated user."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    event_type: str
    category: str
    title: str
    message: str
    entity_type: str | None = None
    entity_id: UUID | None = None
    action_url: str | None = None
    actor_user_id: UUID | None = None
    actor_name: str | None = None
    metadata_json: dict[str, Any]
    is_read: bool
    read_at: datetime | None = None
    created_at: datetime


class InAppNotificationListOut(BaseModel):
    """Paginated in-app notifications list with total and unread count."""

    items: list[InAppNotificationOut]
    total: int
    unread_count: int
    page: int
    page_size: int


class UnreadNotificationCountOut(BaseModel):
    """Unread notification badge count."""

    unread_count: int


class MarkAllReadOut(BaseModel):
    """Result of marking all unread notifications as read."""

    marked_count: int
