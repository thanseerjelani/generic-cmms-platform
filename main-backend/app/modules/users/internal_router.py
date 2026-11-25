"""Internal API router for service-to-service invitation verification."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict

from app.core.internal_auth import verify_internal_service_key
from app.database.session import DbSession
from app.modules.users.repository import UserRepository


class InvitationDeliveryStatusOut(BaseModel):
    """Delivery status response for internal notification dispatcher pre-flight check."""

    model_config = ConfigDict(frozen=True)

    invitation_id: UUID
    status: str
    expires_at: datetime | None = None
    is_eligible_for_delivery: bool
    event_id: UUID | None = None
    rejection_reason: str | None = None


router = APIRouter(
    prefix="/invitations",
    tags=["internal-invitations"],
    dependencies=[Depends(verify_internal_service_key)],
    include_in_schema=False,
)


@router.get(
    "/{invitation_id}/delivery-status",
    response_model=InvitationDeliveryStatusOut,
    summary="Check invitation delivery eligibility (internal)",
)
async def check_invitation_delivery_status(
    invitation_id: UUID,
    event_id: UUID | None = Query(default=None),
    db: DbSession = None,  # type: ignore[assignment]
) -> InvitationDeliveryStatusOut:
    """Verify that an invitation is pending, unexpired, and not superseded before dispatch."""
    repo = UserRepository(db)
    invitation = await repo.get_invitation_by_id(invitation_id)
    if invitation is None:
        return InvitationDeliveryStatusOut(
            invitation_id=invitation_id,
            status="NOT_FOUND",
            is_eligible_for_delivery=False,
            event_id=event_id,
            rejection_reason="NOT_FOUND",
        )

    now = datetime.now(timezone.utc)
    if invitation.status != "PENDING":
        return InvitationDeliveryStatusOut(
            invitation_id=invitation_id,
            status=invitation.status,
            expires_at=invitation.expires_at,
            is_eligible_for_delivery=False,
            event_id=event_id,
            rejection_reason=f"STATUS_{invitation.status}",
        )

    if invitation.expires_at <= now:
        return InvitationDeliveryStatusOut(
            invitation_id=invitation_id,
            status="EXPIRED",
            expires_at=invitation.expires_at,
            is_eligible_for_delivery=False,
            event_id=event_id,
            rejection_reason="EXPIRED",
        )

    is_superseded = await repo.has_newer_invitation_for_user(
        invitation.user_id, invitation.created_at
    )
    if is_superseded:
        return InvitationDeliveryStatusOut(
            invitation_id=invitation_id,
            status=invitation.status,
            expires_at=invitation.expires_at,
            is_eligible_for_delivery=False,
            event_id=event_id,
            rejection_reason="SUPERSEDED",
        )

    if event_id is not None:
        outbox_event = await repo.get_outbox_event_by_aggregate(
            "user_invitation", str(invitation_id)
        )
        if outbox_event is not None and outbox_event.id != event_id:
            return InvitationDeliveryStatusOut(
                invitation_id=invitation_id,
                status=invitation.status,
                expires_at=invitation.expires_at,
                is_eligible_for_delivery=False,
                event_id=event_id,
                rejection_reason="EVENT_ID_MISMATCH",
            )

    return InvitationDeliveryStatusOut(
        invitation_id=invitation_id,
        status=invitation.status,
        expires_at=invitation.expires_at,
        is_eligible_for_delivery=True,
        event_id=event_id,
        rejection_reason=None,
    )
