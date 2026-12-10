"""Core Work Order AMQP command consumer worker (Phase 4).

Consumes ``pm.work_order.create.requested.v1`` from durable queue
``core.work_order_commands`` (bound to ``cmms.events`` with DLX ``cmms.dlx`` ->
``core.work_order_commands.dlq``).

Processing invariants:
1. Validate raw JSON, ``EventEnvelope``, routing key, and strict Pydantic payload.
   Malformed JSON, schema errors, unexpected event types, or SHA-256 inbox
   fingerprint mismatches are rejected with ``requeue=False`` -> DLQ.
2. Claim ``event_id`` in ``core.inbox_events`` inside the same database transaction
   as Work Order creation and ``core.outbox_events`` staging.
3. Duplicate ``event_id`` with identical SHA-256 fingerprint -> harmless idempotent ACK.
4. Permanent business rejection (``PmWorkOrderGenerationRejectedError``) -> mark
   inbox row ``REJECTED``, stage ``work_order.pm_generation_rejected.v1`` in
   ``core.outbox_events``, commit atomically, and ACK.
5. Transient infrastructure/DB failures -> rollback transaction, apply bounded
   in-process retry backoff, then ``nack(requeue=True)`` (never ACK uncommitted work).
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

from app.core.config import Settings, get_settings
from app.database import all_models  # noqa: F401
from app.events.inbox import CoreInboxPayloadMismatchError, CoreInboxRepository
from app.events.outbox import enqueue_outbox_event
from app.events.schemas import (
    EventEnvelope,
    PmWorkOrderCreateRequestedV1Payload,
    PmWorkOrderCreateRequestedV2Payload,
    WorkOrderPmGenerationRejectedV1Payload,
)
from app.events.topology import (
    CORE_WORK_ORDER_COMMANDS_QUEUE_NAME,
    setup_rabbitmq_topology,
)
from app.modules.work_orders.exceptions import PmWorkOrderGenerationRejectedError
from app.modules.work_orders.service import WorkOrderService

if TYPE_CHECKING:
    from types import FrameType

    from aio_pika.abc import AbstractIncomingMessage

logger = logging.getLogger("app.workers.work_order_consumer")

EXPECTED_EVENT_TYPE = "pm.work_order.create.requested.v1"
V2_EVENT_TYPE = "pm.work_order.create.requested.v2"
SUPPORTED_EVENT_TYPES: tuple[str, ...] = (EXPECTED_EVENT_TYPE, V2_EVENT_TYPE)

MessageDisposition = Literal["ACK", "DLQ", "RETRY"]


class CoreWorkOrderCommandConsumer:
    """Transactional AMQP consumer turning PM creation commands into Core Work Orders."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        *,
        settings: Settings | None = None,
        prefetch_count: int = 10,
        max_retries: int = 3,
        retry_backoff_seconds: float = 0.5,
    ) -> None:
        self.session_factory = session_factory
        self.settings = settings or get_settings()
        self.prefetch_count = prefetch_count
        self.max_retries = max_retries
        self.retry_backoff_seconds = retry_backoff_seconds

    async def process_raw_message(
        self,
        body: bytes,
        *,
        routing_key: str | None = None,
    ) -> MessageDisposition:
        """Parse, deduplicate, execute, and atomically commit one command message.

        Returns:
            ``"ACK"`` when processed, rejected cleanly to PM, or deduplicated.
            ``"DLQ"`` when permanently malformed or payload-fingerprint mismatched.
            ``"RETRY"`` when a transient database/runtime error occurred.
        """
        try:
            raw_dict = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            logger.error("Malformed JSON in %s: %s", CORE_WORK_ORDER_COMMANDS_QUEUE_NAME, exc)
            return "DLQ"

        if not isinstance(raw_dict, dict):
            logger.error("Non-object JSON payload in %s", CORE_WORK_ORDER_COMMANDS_QUEUE_NAME)
            return "DLQ"

        try:
            envelope: EventEnvelope[dict[str, Any]] = EventEnvelope[dict[str, Any]].model_validate(
                raw_dict
            )
        except ValidationError as exc:
            logger.error(
                "Invalid EventEnvelope in %s: %s",
                CORE_WORK_ORDER_COMMANDS_QUEUE_NAME,
                exc,
            )
            return "DLQ"

        if envelope.event_type not in SUPPORTED_EVENT_TYPES:
            logger.error(
                "Unexpected event_type '%s' on %s (expected one of %s)",
                envelope.event_type,
                CORE_WORK_ORDER_COMMANDS_QUEUE_NAME,
                SUPPORTED_EVENT_TYPES,
            )
            return "DLQ"

        if routing_key and routing_key != envelope.event_type:
            logger.error(
                "Routing key mismatch: routing_key='%s' vs event_type='%s'",
                routing_key,
                envelope.event_type,
            )
            return "DLQ"

        payload: PmWorkOrderCreateRequestedV1Payload | PmWorkOrderCreateRequestedV2Payload
        try:
            if envelope.event_type == V2_EVENT_TYPE:
                payload = PmWorkOrderCreateRequestedV2Payload.model_validate(envelope.payload)
            else:
                payload = PmWorkOrderCreateRequestedV1Payload.model_validate(envelope.payload)
        except ValidationError as exc:
            logger.error(
                "Invalid %s payload for event_id=%s: %s",
                envelope.event_type,
                envelope.event_id,
                exc,
            )
            return "DLQ"

        if (
            envelope.organization_id is not None
            and envelope.organization_id != payload.organization_id
        ):
            logger.error(
                "Organization mismatch in envelope (%s) vs payload (%s) for event_id=%s",
                envelope.organization_id,
                payload.organization_id,
                envelope.event_id,
            )
            return "DLQ"

        try:
            async with self.session_factory() as session:
                inbox_repo = CoreInboxRepository(session)
                inbox_row, is_new = await inbox_repo.claim_or_check_duplicate(
                    event_id=envelope.event_id,
                    event_type=envelope.event_type,
                    event_version=envelope.event_version,
                    producer=envelope.producer,
                    aggregate_type=envelope.aggregate_type,
                    aggregate_id=envelope.aggregate_id,
                    occurred_at=envelope.occurred_at,
                    payload=envelope.payload,
                    organization_id=payload.organization_id,
                    correlation_id=envelope.correlation_id,
                    initial_status="PROCESSED",
                )
                if not is_new:
                    existing_status = inbox_row.status
                    await session.rollback()
                    logger.info(
                        "Duplicate event_id=%s already recorded with status=%s; ACKing",
                        envelope.event_id,
                        existing_status,
                    )
                    return "ACK"

                wo_service = WorkOrderService(session)
                try:
                    wo, created = await wo_service.create_from_pm_occurrence(
                        payload,
                        correlation_id=envelope.correlation_id,
                        emit_confirmation_on_duplicate=True,
                    )
                    inbox_row.status = "PROCESSED"
                    inbox_row.processed_at = datetime.now(timezone.utc)
                    await session.commit()
                    logger.info(
                        "Processed %s event_id=%s -> work_order=%s (%s, created=%s)",
                        envelope.event_type,
                        envelope.event_id,
                        wo.work_order_number,
                        wo.id,
                        created,
                    )
                    return "ACK"
                except PmWorkOrderGenerationRejectedError as rej:
                    rejected_at = datetime.now(timezone.utc)
                    inbox_row.status = "REJECTED"
                    inbox_row.processed_at = rejected_at
                    inbox_row.error_message = f"{rej.rejection_code}: {rej.message}"[:1000]
                    rejection_payload = WorkOrderPmGenerationRejectedV1Payload(
                        organization_id=payload.organization_id,
                        pm_occurrence_id=payload.pm_occurrence_id,
                        pm_schedule_id=payload.pm_schedule_id,
                        pm_assignment_batch_id=payload.pm_assignment_batch_id,
                        idempotency_key=payload.idempotency_key,
                        error_code=rej.rejection_code,
                        reason=rej.message,
                        rejected_at=rejected_at,
                    )
                    enqueue_outbox_event(
                        session,
                        EventEnvelope(
                            event_type="work_order.pm_generation_rejected.v1",
                            event_version=1,
                            producer="main-backend",
                            aggregate_type="pm_occurrence",
                            aggregate_id=str(payload.pm_occurrence_id),
                            organization_id=payload.organization_id,
                            correlation_id=envelope.correlation_id,
                            payload=rejection_payload,
                        ),
                    )
                    await session.commit()
                    logger.warning(
                        "Rejected PM WO generation for event_id=%s occurrence=%s: %s (%s)",
                        envelope.event_id,
                        payload.pm_occurrence_id,
                        rej.rejection_code,
                        rej.message,
                    )
                    return "ACK"
        except CoreInboxPayloadMismatchError as exc:
            logger.error(
                "Inbox payload mismatch for event_id=%s -> DLQ: %s",
                envelope.event_id,
                exc,
            )
            return "DLQ"
        except Exception as exc:
            logger.exception(
                "Transient error processing event_id=%s -> RETRY: %s",
                envelope.event_id,
                exc,
            )
            return "RETRY"

    async def handle_amqp_message(self, message: AbstractIncomingMessage) -> None:
        """Handle one AMQP delivery with bounded retry and explicit manual ACK/reject/nack."""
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
        reconnect_delay = 5.0
        while not shutdown_event.is_set():
            connection = None
            try:
                logger.info(
                    "Connecting Core Work Order consumer to %s",
                    self.settings.safe_rabbitmq_repr(),
                )
                connection = await aio_pika.connect_robust(self.settings.amqp_url)
                channel = await connection.channel()
                await channel.set_qos(prefetch_count=self.prefetch_count)
                await setup_rabbitmq_topology(channel)

                queue = await channel.get_queue(CORE_WORK_ORDER_COMMANDS_QUEUE_NAME)
                consumer_tag = await queue.consume(self.handle_amqp_message)
                logger.info(
                    "Core Work Order consumer active on queue=%s (tag=%s)",
                    CORE_WORK_ORDER_COMMANDS_QUEUE_NAME,
                    consumer_tag,
                )

                await shutdown_event.wait()
                await queue.cancel(consumer_tag)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error(
                    "Core Work Order consumer connection error: %s; reconnecting in %.1fs",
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
    """CLI entrypoint for ``python -m app.workers.work_order_consumer``."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
        stream=sys.stdout,
    )
    settings = get_settings()
    engine: AsyncEngine = create_async_engine(
        settings.async_database_url,
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=5,
    )
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    shutdown_event = asyncio.Event()

    def _signal_handler(sig: int, _frame: FrameType | None) -> None:
        logger.info("Received signal %d, initiating graceful consumer shutdown...", sig)
        shutdown_event.set()

    signal.signal(signal.SIGINT, _signal_handler)
    signal.signal(signal.SIGTERM, _signal_handler)

    consumer = CoreWorkOrderCommandConsumer(session_factory, settings=settings)
    try:
        await consumer.run_forever(shutdown_event)
    finally:
        await engine.dispose()
        logger.info("Core Work Order consumer exited cleanly.")


if __name__ == "__main__":
    asyncio.run(main())
