"""Helper functions for enqueuing events to the transactional outbox."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.events.models import OutboxEvent
from app.events.schemas import EventEnvelope

if TYPE_CHECKING:
    pass


def enqueue_outbox_event(
    session: AsyncSession,
    envelope: EventEnvelope[Any],
    metadata: dict[str, Any] | None = None,
) -> OutboxEvent:
    """Stage an event in the outbox table within the current transaction.

    This function does NOT commit the session. The caller must coordinate
    the commit within their existing transaction boundary.
    """
    payload_dict = (
        envelope.payload.model_dump(mode="json")
        if hasattr(envelope.payload, "model_dump")
        else envelope.payload
    )

    outbox_record = OutboxEvent(
        id=envelope.event_id,
        event_type=envelope.event_type,
        event_version=envelope.event_version,
        aggregate_type=envelope.aggregate_type,
        aggregate_id=str(envelope.aggregate_id),
        organization_id=envelope.organization_id,
        payload=payload_dict,
        metadata_=metadata or {},
        correlation_id=envelope.correlation_id,
        status="PENDING",
    )
    session.add(outbox_record)
    return outbox_record
