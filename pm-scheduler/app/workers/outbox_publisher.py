"""Transactional Outbox Publisher & Stale Reconciliation Worker for PM Scheduler (Phase 4).

Responsibilities:
1. Atomically dispatch DUE occurrences into ``GENERATION_REQUESTED`` +
   ``pm.work_order.create.requested.v1`` (superseding legacy Phase 3 ``pm.occurrence.created.v1``
   rows explicitly via ``status='SUPERSEDED'`` per OD-4.3).
2. Recover expired ``PROCESSING`` outbox leases.
3. Claim routable ``PENDING`` command events using ``SELECT ... FOR UPDATE SKIP LOCKED``.
4. Publish events to ``cmms.events`` outside database transactions with publisher confirms,
   mandatory routing, exponential backoff + jitter on retry, and terminal ``FAILED`` cap.
5. Periodically reconcile stale ``GENERATION_REQUESTED`` occurrences against Core via
   ``POST /internal/work-orders/pm-lookup`` (zero DB locks held across HTTP calls).
"""

from __future__ import annotations

import asyncio
import logging
import random
import signal
import socket
import sys
import time
from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import PmSettings, get_pm_settings
from app.database import all_models  # noqa: F401
from app.events.publisher import PmBrokerConnectionError, PmMessagingError, PmRabbitMQPublisher
from app.integrations.core_domain.client import CoreDomainClient
from app.modules.preventive_maintenance.enums import OutboxStatus
from app.modules.preventive_maintenance.models.occurrence import PmOutboxEvent
from app.modules.preventive_maintenance.services.reconciliation_service import (
    LEGACY_WO_CREATE_COMMAND_EVENT_TYPE,
    WO_CREATE_COMMAND_EVENT_TYPE,
    PmReconciliationService,
    reconcile_stale_generation_requests,
)

if TYPE_CHECKING:
    from types import FrameType

logger = logging.getLogger("app.workers.outbox_publisher")

ROUTABLE_PM_OUTBOX_EVENT_TYPES: tuple[str, ...] = (
    WO_CREATE_COMMAND_EVENT_TYPE,
    LEGACY_WO_CREATE_COMMAND_EVENT_TYPE,
)


class PmOutboxPublisherWorker:
    """Outbox dispatcher, RabbitMQ publisher, and stale-generation reconciler."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        publisher: PmRabbitMQPublisher,
        settings: PmSettings,
        *,
        core_client: CoreDomainClient | None = None,
        worker_id: str | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.publisher = publisher
        self.settings = settings
        self.core_client = core_client or CoreDomainClient(settings)
        self.worker_id = worker_id or f"{socket.gethostname()}-{uuid4().hex[:8]}"
        self.batch_size = settings.outbox_batch_size
        self.lease_seconds = settings.outbox_lease_seconds
        self.max_retries = settings.outbox_max_retries
        self.poll_interval = settings.outbox_poll_interval_seconds
        self._last_reconcile_monotonic: float = 0.0

    async def dispatch_due_occurrences(self) -> int:
        """Convert DUE occurrences into GENERATION_REQUESTED + Work Order commands."""
        async with self.session_factory() as session:
            svc = PmReconciliationService(session)
            summary = await svc.dispatch_due_occurrences(batch_size=self.batch_size)
            if summary.dispatched_count > 0:
                logger.info(
                    "Dispatched %d DUE PM occurrence(s) (superseded %d legacy outbox rows)",
                    summary.dispatched_count,
                    summary.superseded_legacy_events,
                )
            return summary.dispatched_count

    async def recover_expired_leases(self) -> int:
        """Reclaim events stuck in PROCESSING after lease expiration."""
        cutoff = datetime.now(timezone.utc) - timedelta(seconds=self.lease_seconds)
        async with self.session_factory() as session:
            stmt = (
                update(PmOutboxEvent)
                .where(
                    PmOutboxEvent.status == OutboxStatus.PROCESSING.value,
                    PmOutboxEvent.locked_at < cutoff,
                )
                .values(
                    status=OutboxStatus.PENDING.value,
                    locked_at=None,
                    locked_by=None,
                    last_error="Lease expired; recovered by PM outbox worker",
                )
            )
            res: Any = await session.execute(stmt)
            await session.commit()
            return int(getattr(res, "rowcount", 0))

    async def claim_batch(self) -> list[PmOutboxEvent]:
        """Claim routable PENDING outbox events using ``SELECT FOR UPDATE SKIP LOCKED``."""
        now = datetime.now(timezone.utc)
        async with self.session_factory() as session:
            async with session.begin():
                stmt = (
                    select(PmOutboxEvent)
                    .where(
                        PmOutboxEvent.status == OutboxStatus.PENDING.value,
                        PmOutboxEvent.event_type.in_(ROUTABLE_PM_OUTBOX_EVENT_TYPES),
                        PmOutboxEvent.available_at <= now,
                    )
                    .order_by(PmOutboxEvent.available_at.asc(), PmOutboxEvent.created_at.asc())
                    .limit(self.batch_size)
                    .with_for_update(skip_locked=True)
                )
                events = list((await session.execute(stmt)).scalars().all())
                if not events:
                    return []

                for ev in events:
                    ev.status = OutboxStatus.PROCESSING.value
                    ev.locked_at = now
                    ev.locked_by = self.worker_id
                    ev.attempts = ev.attempts + 1
            return events

    async def publish_batch(self, events: list[PmOutboxEvent]) -> int:
        """Publish claimed events to RabbitMQ outside of database transactions."""
        published_count = 0
        for event in events:
            envelope = {
                "event_id": str(event.id),
                "event_type": event.event_type,
                "event_version": event.event_version,
                "occurred_at": event.created_at.isoformat(),
                "producer": "pm-scheduler",
                "aggregate_type": event.aggregate_type,
                "aggregate_id": event.aggregate_id,
                "organization_id": str(event.organization_id),
                "correlation_id": event.correlation_id,
                "payload": event.payload,
            }
            try:
                await self.publisher.publish_event(
                    event_id=event.id,
                    event_type=event.event_type,
                    payload_envelope=envelope,
                    correlation_id=event.correlation_id,
                )
                await self._mark_published(event.id)
                published_count += 1
            except PmMessagingError as exc:
                sanitized = str(exc)[:500]
                logger.error(
                    "Failed to publish PM outbox event %s (%s): %s",
                    event.id,
                    event.event_type,
                    sanitized,
                )
                await self._handle_publish_failure(event.id, event.attempts, sanitized)
        return published_count

    async def _mark_published(self, event_id: UUID) -> None:
        now = datetime.now(timezone.utc)
        async with self.session_factory() as session:
            await session.execute(
                update(PmOutboxEvent)
                .where(PmOutboxEvent.id == event_id)
                .values(
                    status=OutboxStatus.PUBLISHED.value,
                    published_at=now,
                    locked_at=None,
                    locked_by=None,
                    last_error=None,
                )
            )
            await session.commit()

    async def _handle_publish_failure(
        self,
        event_id: UUID,
        attempts: int,
        error_msg: str,
    ) -> None:
        now = datetime.now(timezone.utc)
        async with self.session_factory() as session:
            if attempts >= self.max_retries:
                await session.execute(
                    update(PmOutboxEvent)
                    .where(PmOutboxEvent.id == event_id)
                    .values(
                        status=OutboxStatus.FAILED.value,
                        locked_at=None,
                        locked_by=None,
                        last_error=f"Max retries ({self.max_retries}) exceeded. Last: {error_msg}",
                    )
                )
            else:
                backoff = min(2**attempts, 300)
                jitter = random.uniform(0.0, 1.0)
                next_available = now + timedelta(seconds=backoff + jitter)
                await session.execute(
                    update(PmOutboxEvent)
                    .where(PmOutboxEvent.id == event_id)
                    .values(
                        status=OutboxStatus.PENDING.value,
                        available_at=next_available,
                        locked_at=None,
                        locked_by=None,
                        last_error=error_msg,
                    )
                )
            await session.commit()

    async def process_cycle(self, *, run_reconciliation: bool = False) -> int:
        """Execute one complete dispatch + lease recovery + publish cycle."""
        await self.dispatch_due_occurrences()
        await self.recover_expired_leases()

        if run_reconciliation:
            await reconcile_stale_generation_requests(
                self.session_factory,
                core_client=self.core_client,
                stale_after_seconds=self.settings.reconciliation_stale_after_seconds,
                batch_size=self.settings.reconciliation_batch_size,
            )

        events = await self.claim_batch()
        if not events:
            return 0
        return await self.publish_batch(events)

    async def run_forever(self, shutdown_event: asyncio.Event) -> None:
        """Run polling loop until shutdown signal is received."""
        logger.info(
            "Starting PM Outbox Publisher worker %s (poll=%.1fs, batch=%d)",
            self.worker_id,
            self.poll_interval,
            self.batch_size,
        )
        while not shutdown_event.is_set():
            try:
                now_mono = time.monotonic()
                should_reconcile = (
                    now_mono - self._last_reconcile_monotonic
                    >= self.settings.reconciliation_poll_interval_seconds
                )
                if should_reconcile:
                    self._last_reconcile_monotonic = now_mono

                published = await self.process_cycle(run_reconciliation=should_reconcile)
                if published >= self.batch_size:
                    continue
            except PmBrokerConnectionError as exc:
                logger.error("RabbitMQ connection error in PM outbox worker: %s", exc)
            except Exception as exc:
                logger.exception("Unexpected error in PM outbox worker cycle: %s", exc)

            try:
                await asyncio.wait_for(shutdown_event.wait(), timeout=self.poll_interval)
            except asyncio.TimeoutError:
                pass


async def main() -> None:
    """CLI entrypoint for ``python -m app.workers.outbox_publisher``."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        stream=sys.stdout,
    )
    settings = get_pm_settings()
    engine: AsyncEngine = create_async_engine(
        settings.async_database_url,
        pool_pre_ping=True,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
    )
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    publisher = PmRabbitMQPublisher(settings)

    shutdown_event = asyncio.Event()

    def _signal_handler(sig: int, _frame: FrameType | None) -> None:
        logger.info("Received signal %d, shutting down PM outbox publisher...", sig)
        shutdown_event.set()

    signal.signal(signal.SIGINT, _signal_handler)
    signal.signal(signal.SIGTERM, _signal_handler)

    worker = PmOutboxPublisherWorker(session_factory, publisher, settings)
    try:
        try:
            await publisher.connect()
        except PmBrokerConnectionError as exc:
            logger.warning("Initial RabbitMQ connection failed (will retry in loop): %s", exc)
        await worker.run_forever(shutdown_event)
    finally:
        await publisher.close()
        await engine.dispose()
        logger.info("PM outbox publisher exited cleanly.")


if __name__ == "__main__":
    asyncio.run(main())
