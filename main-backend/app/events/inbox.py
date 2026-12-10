"""Durable inbound AMQP event deduplication and SHA-256 envelope fingerprinting for Core.

Mirrors the established MaintOps Notification Service inbox pattern:
1. Canonical full-envelope SHA-256 fingerprint across event metadata and payload.
2. Atomic ``INSERT ... ON CONFLICT (event_id) DO NOTHING`` in the active Core DB transaction.
3. Duplicate ``event_id`` with matching fingerprint -> harmless idempotent duplicate.
4. Duplicate ``event_id`` with different fingerprint -> ``CoreInboxPayloadMismatchError`` (DLQ).
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, Text, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from app.core.exceptions import ConflictError
from app.database.base import Base


class CoreInboxPayloadMismatchError(ConflictError):
    """Raised when an existing inbox event_id is re-delivered with a different payload digest."""

    error_code = "INBOX_PAYLOAD_MISMATCH"


class CoreInboxEvent(Base):
    """Durable inbound AMQP event ledger owned by Core in schema ``core``."""

    __tablename__ = "inbox_events"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PROCESSED', 'IGNORED', 'REJECTED', 'FAILED')",
            name="status_valid",
        ),
        CheckConstraint(
            "event_version >= 1",
            name="version_positive",
        ),
        Index("ix_core_inbox_events_type_received", "event_type", "received_at"),
        Index("ix_core_inbox_events_aggregate", "aggregate_type", "aggregate_id"),
        {"schema": "core"},
    )

    event_id: Mapped[UUID] = mapped_column(primary_key=True)
    event_type: Mapped[str] = mapped_column(String(100), nullable=False)
    event_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    producer: Mapped[str] = mapped_column(String(64), nullable=False)
    aggregate_type: Mapped[str] = mapped_column(String(100), nullable=False)
    aggregate_id: Mapped[str] = mapped_column(String(100), nullable=False)
    payload_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    organization_id: Mapped[UUID | None] = mapped_column(nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="PROCESSED",
        server_default=text("'PROCESSED'"),
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)


def compute_event_fingerprint(
    *,
    event_id: UUID,
    event_type: str,
    event_version: int,
    producer: str,
    aggregate_type: str,
    aggregate_id: str,
    occurred_at: datetime,
    payload: dict[str, Any],
    organization_id: UUID | None = None,
    correlation_id: str | None = None,
) -> str:
    """Compute deterministic canonical SHA-256 hex digest of an EventEnvelope."""
    iso_occurred = (
        occurred_at.astimezone(timezone.utc).isoformat()
        if occurred_at.tzinfo is not None
        else occurred_at.replace(tzinfo=timezone.utc).isoformat()
    )
    envelope_dict = {
        "aggregate_id": str(aggregate_id),
        "aggregate_type": aggregate_type,
        "correlation_id": correlation_id,
        "event_id": str(event_id),
        "event_type": event_type,
        "event_version": event_version,
        "occurred_at": iso_occurred,
        "organization_id": str(organization_id) if organization_id else None,
        "payload": payload,
        "producer": producer,
    }
    canonical = json.dumps(envelope_dict, sort_keys=True, default=str, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class CoreInboxRepository:
    """Transactional inbox deduplication repository for Core AMQP consumers."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def claim_or_check_duplicate(
        self,
        *,
        event_id: UUID,
        event_type: str,
        event_version: int,
        producer: str,
        aggregate_type: str,
        aggregate_id: str,
        occurred_at: datetime,
        payload: dict[str, Any],
        organization_id: UUID | None = None,
        correlation_id: str | None = None,
        initial_status: str = "PROCESSED",
    ) -> tuple[CoreInboxEvent, bool]:
        """Claim an event_id atomically inside the caller's open transaction.

        Returns ``(inbox_row, is_new)``.
        Raises ``CoreInboxPayloadMismatchError`` if ``event_id`` already exists with a
        different canonical fingerprint.
        """
        now = datetime.now(timezone.utc)
        fingerprint = compute_event_fingerprint(
            event_id=event_id,
            event_type=event_type,
            event_version=event_version,
            producer=producer,
            aggregate_type=aggregate_type,
            aggregate_id=str(aggregate_id),
            occurred_at=occurred_at,
            payload=payload,
            organization_id=organization_id,
            correlation_id=correlation_id,
        )

        stmt = (
            pg_insert(CoreInboxEvent)
            .values(
                event_id=event_id,
                event_type=event_type,
                event_version=event_version,
                producer=producer,
                aggregate_type=aggregate_type,
                aggregate_id=str(aggregate_id),
                payload_sha256=fingerprint,
                organization_id=organization_id,
                correlation_id=correlation_id,
                status=initial_status,
                received_at=now,
                processed_at=now,
            )
            .on_conflict_do_nothing(index_elements=["event_id"])
            .returning(CoreInboxEvent.event_id)
        )
        inserted_id = (await self.session.execute(stmt)).scalar_one_or_none()
        row = (
            await self.session.execute(
                select(CoreInboxEvent).where(CoreInboxEvent.event_id == event_id)
            )
        ).scalar_one()

        if inserted_id is None:
            if row.payload_sha256 != fingerprint:
                raise CoreInboxPayloadMismatchError(
                    f"Duplicate event_id '{event_id}' received with mismatched payload fingerprint."
                )
            return row, False

        return row, True
