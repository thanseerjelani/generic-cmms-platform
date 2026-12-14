"""Transactional Outbox Publisher Worker for main-backend.

Claims pending events from core.outbox_events using SELECT ... FOR UPDATE SKIP LOCKED
and publishes them to RabbitMQ exchange cmms.events with publisher confirms.
"""

from __future__ import annotations

import asyncio
import logging
import random
import signal
import socket
import sys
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

from app.core.config import Settings, get_settings
from app.database import all_models  # noqa: F401
from app.events.models import OutboxEvent
from app.events.publisher import BrokerConnectionError, MessagingError, RabbitMQPublisher

if TYPE_CHECKING:
    from types import FrameType

logger = logging.getLogger("app.workers.outbox_publisher")


class OutboxPublisherWorker:
    """Outbox publisher orchestrator implementing at-least-once delivery."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        publisher: RabbitMQPublisher,
        settings: Settings,
        worker_id: str | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.publisher = publisher
        self.settings = settings
        self.worker_id = worker_id or f"{socket.gethostname()}-{uuid4().hex[:8]}"
        self.batch_size = settings.outbox_batch_size
        self.lease_seconds = settings.outbox_lease_seconds
        self.max_retries = settings.outbox_max_retries
        self.poll_interval = settings.outbox_poll_interval_seconds

    async def recover_expired_leases(self) -> int:
        """Reclaim events stuck in PROCESSING where the lease has expired."""
        cutoff = datetime.now(timezone.utc) - timedelta(seconds=self.lease_seconds)
        async with self.session_factory() as session:
            stmt = (
                update(OutboxEvent)
                .where(
                    OutboxEvent.status == "PROCESSING",
                    OutboxEvent.locked_at < cutoff,
                )
                .values(
                    status="PENDING",
                    locked_at=None,
                    locked_by=None,
                    last_error="Lease expired; recovered by outbox worker",
                )
            )
            res: Any = await session.execute(stmt)
            await session.commit()
            recovered = int(getattr(res, "rowcount", 0))
            if recovered > 0:
                logger.warning(
                    "Recovered %d expired outbox lease(s) stuck since %s",
                    recovered,
                    cutoff.isoformat(),
                )
            return recovered

    async def claim_batch(self) -> list[OutboxEvent]:
        """Claim a batch of eligible PENDING events using SELECT FOR UPDATE SKIP LOCKED."""
        now = datetime.now(timezone.utc)
        async with self.session_factory() as session:
            async with session.begin():
                # 1. Select eligible rows with SKIP LOCKED
                stmt = (
                    select(OutboxEvent)
                    .where(
                        OutboxEvent.status == "PENDING",
                        OutboxEvent.available_at <= now,
                    )
                    .order_by(OutboxEvent.available_at.asc(), OutboxEvent.created_at.asc())
                    .limit(self.batch_size)
                    .with_for_update(skip_locked=True)
                )
                res = await session.execute(stmt)
                events = list(res.scalars().all())
                if not events:
                    return []

                # 2. Transition rows to PROCESSING within claim transaction
                event_ids = [e.id for e in events]
                claim_stmt = (
                    update(OutboxEvent)
                    .where(OutboxEvent.id.in_(event_ids))
                    .values(
                        status="PROCESSING",
                        locked_at=now,
                        locked_by=self.worker_id,
                        attempts=OutboxEvent.attempts + 1,
                    )
                )
                await session.execute(claim_stmt)

            # Claim transaction is committed here. Row locks are released.
            return events

    async def publish_batch(self, events: list[OutboxEvent]) -> int:
        """Publish claimed events to RabbitMQ outside of database transactions."""
        published_count = 0

        for event in events:
            envelope = {
                "event_id": str(event.id),
                "event_type": event.event_type,
                "event_version": event.event_version,
                "occurred_at": event.created_at.isoformat(),
                "producer": "main-backend",
                "aggregate_type": event.aggregate_type,
                "aggregate_id": event.aggregate_id,
                "organization_id": str(event.organization_id) if event.organization_id else None,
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
                # Success: Mark PUBLISHED in a quick separate transaction
                await self._mark_published(event.id)
                published_count += 1
            except MessagingError as exc:
                sanitized_error = str(exc)[:500]
                logger.error(
                    "Failed to publish outbox event %s (type=%s): %s",
                    event.id,
                    event.event_type,
                    sanitized_error,
                )
                await self._handle_publish_failure(event.id, event.attempts + 1, sanitized_error)

        return published_count

    async def _mark_published(self, event_id: UUID) -> None:
        """Update event row to PUBLISHED."""
        now = datetime.now(timezone.utc)
        async with self.session_factory() as session:
            stmt = (
                update(OutboxEvent)
                .where(OutboxEvent.id == event_id)
                .values(
                    status="PUBLISHED",
                    published_at=now,
                    locked_at=None,
                    locked_by=None,
                    last_error=None,
                )
            )
            await session.execute(stmt)
            await session.commit()

    async def _handle_publish_failure(
        self,
        event_id: UUID,
        attempts: int,
        error_message: str,
    ) -> None:
        """Handle publication failure: retry with backoff or mark FAILED if retries exhausted."""
        now = datetime.now(timezone.utc)
        async with self.session_factory() as session:
            if attempts >= self.max_retries:
                err_text = f"Retries exhausted ({attempts}/{self.max_retries}): {error_message}"
                stmt = (
                    update(OutboxEvent)
                    .where(OutboxEvent.id == event_id)
                    .values(
                        status="FAILED",
                        locked_at=None,
                        locked_by=None,
                        last_error=err_text[:1000],
                    )
                )
                logger.error(
                    "Outbox event %s marked FAILED after %d attempts",
                    event_id,
                    attempts,
                )
            else:
                # Exponential backoff with jitter (max 5 minutes)
                backoff = min(300.0, (2.0 ** min(attempts, 8)) + random.uniform(0.5, 1.5))
                next_available = now + timedelta(seconds=backoff)
                err_text = f"Attempt {attempts} failed: {error_message}"
                stmt = (
                    update(OutboxEvent)
                    .where(OutboxEvent.id == event_id)
                    .values(
                        status="PENDING",
                        available_at=next_available,
                        locked_at=None,
                        locked_by=None,
                        last_error=err_text[:1000],
                    )
                )
                logger.warning(
                    "Outbox event %s rescheduled for retry in %.1fs (attempt %d)",
                    event_id,
                    backoff,
                    attempts,
                )

            await session.execute(stmt)
            await session.commit()

    async def process_cycle(self) -> int:
        """Execute a single polling cycle: recover expired leases, claim batch, publish."""
        await self.recover_expired_leases()
        events = await self.claim_batch()
        if not events:
            return 0
        return await self.publish_batch(events)

    async def run(self, shutdown_event: asyncio.Event | None = None) -> None:
        """Continuous execution loop until shutdown is signaled."""
        logger.info(
            "Starting outbox publisher worker [%s] (batch_size=%d, poll=%.1fs, lease=%ds)",
            self.worker_id,
            self.batch_size,
            self.poll_interval,
            self.lease_seconds,
        )

        last_overdue_scan_mono = 0.0
        overdue_scan_interval = 900.0

        while shutdown_event is None or not shutdown_event.is_set():
            try:
                now_mono = asyncio.get_running_loop().time()
                if now_mono - last_overdue_scan_mono >= overdue_scan_interval:
                    last_overdue_scan_mono = now_mono
                    try:
                        from app.modules.work_orders.overdue_notifier import (
                            scan_and_enqueue_overdue_work_orders,
                        )

                        async with self.session_factory() as scan_session:
                            enqueued = await scan_and_enqueue_overdue_work_orders(scan_session)
                            if enqueued:
                                logger.info(
                                    "Enqueued %d daily overdue Work Order notification(s)",
                                    enqueued,
                                )
                    except Exception as scan_exc:
                        logger.warning(
                            "Overdue Work Order scan failed (will retry next interval): %s",
                            type(scan_exc).__name__,
                        )

                published = await self.process_cycle()
                if published == 0:
                    # No work available, wait for poll interval
                    if shutdown_event is not None:
                        try:
                            await asyncio.wait_for(
                                shutdown_event.wait(),
                                timeout=self.poll_interval,
                            )
                            break
                        except asyncio.TimeoutError:
                            pass
                    else:
                        await asyncio.sleep(self.poll_interval)
            except asyncio.CancelledError:
                logger.info("Outbox publisher task cancelled.")
                break
            except BrokerConnectionError as b_err:
                logger.warning(
                    "RabbitMQ connection issue: %s. Backing off for %.1fs...",
                    b_err,
                    self.poll_interval * 2,
                )
                await asyncio.sleep(self.poll_interval * 2)
            except Exception as exc:
                logger.exception("Unexpected error in outbox worker loop: %s", exc)
                await asyncio.sleep(self.poll_interval)

        logger.info("Outbox publisher worker [%s] stopped.", self.worker_id)


def _setup_signal_handlers(shutdown_event: asyncio.Event) -> None:
    """Install signal handlers for clean worker shutdown."""
    def _sig_handler(signum: int, frame: FrameType | None) -> None:
        logger.info("Signal %d received, requesting worker shutdown...", signum)
        shutdown_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, _sig_handler)
        except (ValueError, AttributeError):
            pass


async def run_worker() -> None:
    """Entry point for standalone outbox publisher process."""
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

    settings = get_settings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    logger.info("Connecting database engine for outbox publisher (%s)", settings.safe_db_repr())
    engine: AsyncEngine = create_async_engine(
        settings.async_database_url,
        pool_size=5,
        max_overflow=5,
        pool_timeout=15,
        connect_args={"prepare_threshold": None},
    )
    session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
        autocommit=False,
    )

    logger.info("Initializing RabbitMQ publisher (%s)", settings.safe_rabbitmq_repr())
    publisher = RabbitMQPublisher(settings.amqp_url)

    shutdown_event = asyncio.Event()
    _setup_signal_handlers(shutdown_event)

    worker = OutboxPublisherWorker(
        session_factory=session_factory,
        publisher=publisher,
        settings=settings,
    )

    try:
        await worker.run(shutdown_event)
    finally:
        logger.info("Closing publisher and database resources...")
        await publisher.close()
        await engine.dispose()
        logger.info("Shutdown complete.")


if __name__ == "__main__":
    asyncio.run(run_worker())
