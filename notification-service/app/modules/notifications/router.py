"""REST API router for per-user in-app notifications."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_db_session
from app.core.security import AuthenticatedNotificationUser, get_current_notification_user
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.schemas import (
    InAppNotificationListOut,
    InAppNotificationOut,
    MarkAllReadOut,
    UnreadNotificationCountOut,
)

router = APIRouter(prefix="/api/v1/notifications", tags=["notifications"])


@router.get(
    "",
    response_model=InAppNotificationListOut,
    summary="List authenticated user's in-app notifications",
)
async def list_notifications(
    current_user: Annotated[AuthenticatedNotificationUser, Depends(get_current_notification_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
    unread_only: bool = Query(default=False),
    category: str | None = Query(default=None),
    search: str | None = Query(default=None),
    from_at: datetime | None = Query(default=None),
    to_at: datetime | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> InAppNotificationListOut:
    """Return paginated in-app notifications strictly scoped to the caller."""
    repo = NotificationRepository(session)
    rows, total, unread_count = await repo.list_in_app_notifications(
        organization_id=current_user.organization_id,
        recipient_user_id=current_user.user_id,
        unread_only=unread_only,
        category=category,
        search=search,
        from_at=from_at,
        to_at=to_at,
        page=page,
        page_size=page_size,
    )
    return InAppNotificationListOut(
        items=[InAppNotificationOut.model_validate(r) for r in rows],
        total=total,
        unread_count=unread_count,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/unread-count",
    response_model=UnreadNotificationCountOut,
    summary="Get unread notification count for authenticated user",
)
async def get_unread_count(
    current_user: Annotated[AuthenticatedNotificationUser, Depends(get_current_notification_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> UnreadNotificationCountOut:
    """Return unread in-app notification count for the header bell badge."""
    repo = NotificationRepository(session)
    count = await repo.get_unread_in_app_count(
        organization_id=current_user.organization_id,
        recipient_user_id=current_user.user_id,
    )
    return UnreadNotificationCountOut(unread_count=count)


@router.patch(
    "/{notification_id}/read",
    response_model=InAppNotificationOut,
    summary="Mark one in-app notification as read",
)
async def mark_notification_read(
    notification_id: UUID,
    current_user: Annotated[AuthenticatedNotificationUser, Depends(get_current_notification_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> InAppNotificationOut:
    """Mark a single notification as read if owned by the caller."""
    repo = NotificationRepository(session)
    row = await repo.mark_in_app_read(
        organization_id=current_user.organization_id,
        recipient_user_id=current_user.user_id,
        notification_id=notification_id,
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notification not found.",
        )
    return InAppNotificationOut.model_validate(row)


@router.post(
    "/mark-all-read",
    response_model=MarkAllReadOut,
    summary="Mark all unread in-app notifications as read",
)
async def mark_all_notifications_read(
    current_user: Annotated[AuthenticatedNotificationUser, Depends(get_current_notification_user)],
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> MarkAllReadOut:
    """Mark all unread notifications as read for the caller."""
    repo = NotificationRepository(session)
    count = await repo.mark_all_in_app_read(
        organization_id=current_user.organization_id,
        recipient_user_id=current_user.user_id,
    )
    return MarkAllReadOut(marked_count=count)
