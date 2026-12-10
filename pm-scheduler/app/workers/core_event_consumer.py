"""PM Scheduler AMQP consumer for Core Work Order lifecycle events (Phase 4).

Consumes durable queue ``pm.core_events`` bound to ``cmms.events`` for:
- ``work_order.pm_created.v1``
- ``work_order.pm_generation_rejected.v1``
- ``work_order.pm_verified.v1``
- ``work_order.pm_closed.v1``
- ``work_order.pm_cancelled.v1``

Processing invariants:
1. Validate JSON, ``EventEnvelope``, routing key, and strict Pydantic payload.
   Malformed messages, unknown event types, or SHA-256 inbox fingerprint mismatches
   are rejected with ``requeue=False`` -> ``pm.core_events.dlq``.
2. Claim ``event_id`` in ``pm.inbox_events`` inside the same database transaction as
   the PM occurrence / schedule-rule mutation so commit and deduplication are atomic.
3. Duplicate ``event_id`` with matching fingerprint -> harmless idempotent ACK.
4. Data-integrity conflicts (e.g., mismatched ``work_order_id`` or invalid verification
   policy flag) -> rollback state mutation and dead-letter without advancing recurrence.
5. Transient DB/runtime errors -> bounded in-process retry then ``nack(requeue=True)``.
"""

from __future__ import annotations

import asyncio
import json
import logging
import signal
import sys
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any, Literal

import aio_pika
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import PmSettings, get_pm_settings
from app.core.exceptions import ConflictError
from app.database import all_models  # noqa: F401
from app.events.topology import (
    PM_CORE_EVENT_ROUTING_KEYS,
    PM_CORE_EVENTS_QUEUE_NAME,
    setup_pm_rabbitmq_topology,
)
from app.modules.preventive_maintenance.exceptions import RecurrenceCalculationError
from app.modules.preventive_maintenance.models.inbox import (
    PmInboxPayloadMismatchError,
    PmInboxRepository,
)
from app.modules.preventive_maintenance.schemas.events import (
    EventEnvelope,
    WorkOrderPmCancelledV1Payload,
    WorkOrderPmClosedV1Payload,
    WorkOrderPmCreatedV1Payload,
    WorkOrderPmGenerationRejectedV1Payload,
    WorkOrderPmVerifiedV1Payload,
)
from app.modules.preventive_maintenance.services.reconciliation_service import (
    PmReconciliationService,
)

if TYPE_CHECKING:
    from types import FrameType

    from aio_pika.abc import AbstractIncomingMessage

logger = logging.getLogger("app.workers.core_event_consumer")

MessageDisposition = Literal["ACK", "DLQ", "RETRY"]

SUPPORTED_EVENT_TYPES: frozenset[str] = frozenset(PM_CORE_EVENT_ROUTING_KEYS)


class PmCoreEventConsumer:
    """Transactional AMQP consumer applying Core Work Order events onto PM occurrences."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        settings: PmSettings | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.settings = settings or get_pm_settings()
        self.prefetch_count = self.settings.consumer_prefetch_count
        self.max_retries = self.settings.consumer_max_retries
        self.retry_backoff_seconds = self.settings.consumer_retry_backoff_seconds

    async def process_raw_message(
        self,
        body: bytes,
        *,
        routing_key: str | None = None,
    ) -> MessageDisposition:
        """Parse, deduplicate, apply, and atomically commit one Core lifecycle event."""
        try:
            raw_dict = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            logger.error("Malformed JSON in %s: %s", PM_CORE_EVENTS_QUEUE_NAME, exc)
            return "DLQ"

        if not isinstance(raw_dict, dict):
            logger.error("Non-object JSON payload in %s", PM_CORE_EVENTS_QUEUE_NAME)
            return "DLQ"

        try:
            envelope: EventEnvelope[dict[str, Any]] = EventEnvelope[dict[str, Any]].model_validate(
                raw_dict
            )
        except ValidationError as exc:
            logger.error("Invalid EventEnvelope in %s: %s", PM_CORE_EVENTS_QUEUE_NAME, exc)
            return "DLQ"

        if envelope.event_type not in SUPPORTED_EVENT_TYPES:
            logger.error(
                "Unsupported event_type '%s' on %s",
                envelope.event_type,
                PM_CORE_EVENTS_QUEUE_NAME,
            )
            return "DLQ"

        if routing_key and routing_key != envelope.event_type:
            logger.error(
                "Routing key mismatch on %s: routing_key='%s' vs event_type='%s'",
                PM_CORE_EVENTS_QUEUE_NAME,
                routing_key,
                envelope.event_type,
            )
            return "DLQ"

        try:
            typed_payload = self._validate_payload(envelope.event_type, envelope.payload)
        except ValidationError as exc:
            logger.error(
                "Invalid payload for %s event_id=%s: %s",
                envelope.event_type,
                envelope.event_id,
                exc,
            )
            return "DLQ"

        if (
            envelope.organization_id is not None
            and envelope.organization_id != typed_payload.organization_id
        ):
            logger.error(
                "Organization mismatch in envelope (%s) vs payload (%s) for event_id=%s",
                envelope.organization_id,
                typed_payload.organization_id,
                envelope.event_id,
            )
            return "DLQ"

        try:
            async with self.session_factory() as session:
                inbox_repo = PmInboxRepository(session)
                inbox_row, is_new = await inbox_repo.claim_or_check_duplicate(
                    event_id=envelope.event_id,
                    event_type=envelope.event_type,
                    event_version=envelope.event_version,
                    producer=envelope.producer,
                    aggregate_type=envelope.aggregate_type,
                    aggregate_id=envelope.aggregate_id,
                    occurred_at=envelope.occurred_at,
                    payload=envelope.payload,
                    organization_id=typed_payload.organization_id,
                    correlation_id=envelope.correlation_id,
                    initial_status="PROCESSED",
                )
                if not is_new:
                    existing_status = inbox_row.status
                    await session.rollback()
                    logger.info(
                        "Duplicate PM inbox event_id=%s already recorded (%s); ACKing",
                        envelope.event_id,
                        existing_status,
                    )
                    return "ACK"

                reconciler = PmReconciliationService(session)
                result = await self._dispatch_event(reconciler, typed_payload)
                if result is None:
                    inbox_row.status = "IGNORED"
                else:
                    inbox_row.status = "PROCESSED"
                inbox_row.processed_at = datetime.now(timezone.utc)
                await session.commit()
                return "ACK"
        except PmInboxPayloadMismatchError as exc:
            logger.error(
                "PM inbox fingerprint mismatch for event_id=%s: %s",
                envelope.event_id,
                exc,
            )
            return "DLQ"
        except (ConflictError, RecurrenceCalculationError) as exc:
            logger.error(
                "Domain integrity rejection for %s event_id=%s -> DLQ: %s",
                envelope.event_type,
                envelope.event_id,
                exc,
            )
            return "DLQ"
        except Exception as exc:
            logger.exception(
                "Transient error processing %s event_id=%s -> RETRY: %s",
                envelope.event_type,
                envelope.event_id,
                exc,
            )
            return "RETRY"

    @staticmethod
    def _validate_payload(
        event_type: str,
        payload_dict: dict[str, Any],
    ) -> (
        WorkOrderPmCreatedV1Payload
        | WorkOrderPmGenerationRejectedV1Payload
        | WorkOrderPmVerifiedV1Payload
        | WorkOrderPmClosedV1Payload
        | WorkOrderPmCancelledV1Payload
    ):
        if event_type == "work_order.pm_created.v1":
            return WorkOrderPmCreatedV1Payload.model_validate(payload_dict)
        if event_type == "work_order.pm_generation_rejected.v1":
            return WorkOrderPmGenerationRejectedV1Payload.model_validate(payload_dict)
        if event_type == "work_order.pm_verified.v1":
            return WorkOrderPmVerifiedV1Payload.model_validate(payload_dict)
        if event_type == "work_order.pm_closed.v1":
            return WorkOrderPmClosedV1Payload.model_validate(payload_dict)
        return WorkOrderPmCancelledV1Payload.model_validate(payload_dict)

    @staticmethod
    async def _dispatch_event(
        reconciler: PmReconciliationService,
        payload: (
            WorkOrderPmCreatedV1Payload
            | WorkOrderPmGenerationRejectedV1Payload
            | WorkOrderPmVerifiedV1Payload
            | WorkOrderPmClosedV1Payload
            | WorkOrderPmCancelledV1Payload
        ),
    ) -> Any:
        if isinstance(payload, WorkOrderPmCreatedV1Payload):
            return await reconciler.apply_work_order_created(payload, commit=False)
        if isinstance(payload, WorkOrderPmGenerationRejectedV1Payload):
            return await reconciler.apply_work_order_generation_rejected(payload, commit=False)
        if isinstance(payload, WorkOrderPmVerifiedV1Payload):
            return await reconciler.apply_work_order_verified(payload, commit=False)
        if isinstance(payload, WorkOrderPmClosedV1Payload):
            return await reconciler.apply_work_order_closed(payload, commit=False)
        return await reconciler.apply_work_order_cancelled(payload, commit=False)

    async def handle_amqp_message(self, message: AbstractIncomingMessage) -> None:
        """Process one AMQP delivery with bounded retry and explicit manual ACK/reject/nack."""
        disposition: MessageDisposition = "RETRY"
        for attempt in range(1, self.max_retries + 1):
            disposition = await self.process_raw_message(
                message.body,
                routing_key=message.routing_key,
            )
            if disposition != "RETRY":
                break
            if attempt < self.max_retries:
                await asyncio.sleep(self.retry_backoff_seconds * (2 ** (attempt - 1)))

        if disposition == "ACK":
            await message.ack()
        elif disposition == "DLQ":
            await message.reject(requeue=False)
        else:
            await message.nack(requeue=True)

    async def run_forever(self, shutdown_event: asyncio.Event) -> None:
        """Connect to RabbitMQ, declare topology, and consume until shutdown."""
        reconnect_delay = self.settings.consumer_reconnect_delay_seconds
        while not shutdown_event.is_set():
            connection = None
            try:
                logger.info(
                    "Connecting PM Core event consumer to %s",
                    self.settings.safe_rabbitmq_repr,
                )
                connection = await aio_pika.connect_robust(self.settings.amqp_url)
                channel = await connection.channel()
                await channel.set_qos(prefetch_count=self.prefetch_count)
                await setup_pm_rabbitmq_topology(channel)

                queue = await channel.get_queue(PM_CORE_EVENTS_QUEUE_NAME)
                consumer_tag = await queue.consume(self.handle_amqp_message)
                logger.info(
                    "PM Core event consumer active on queue=%s (tag=%s)",
                    PM_CORE_EVENTS_QUEUE_NAME,
                    consumer_tag,
                )

                await shutdown_event.wait()
                await queue.cancel(consumer_tag)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error(
                    "PM Core event consumer connection error: %s; reconnecting in %.1fs",
                    exc,
                    reconnect_delay,
                )
                try:
                    await asyncio.wait_for(shutdown_event.wait(), timeout=reconnect_delay)
                except asyncio.TimeoutError:
                    pass
            finally:
                if connection is not None and not connection.is_closed:
                    await connection.close()


async def main() -> None:
    """CLI entrypoint for ``python -m app.workers.core_event_consumer``."""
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

    shutdown_event = asyncio.Event()

    def _signal_handler(sig: int, _frame: FrameType | None) -> None:
        logger.info("Received signal %d, shutting down PM Core event consumer...", sig)
        shutdown_event.set()

    signal.signal(signal.SIGINT, _signal_handler)
    signal.signal(signal.SIGTERM, _signal_handler)

    consumer = PmCoreEventConsumer(session_factory, settings=settings)
    try:
        await consumer.run_forever(shutdown_event)
    finally:
        await engine.dispose()
        logger.info("PM Core event consumer exited cleanly.")


if __name__ == "__main__":
    asyncio.run(main())
