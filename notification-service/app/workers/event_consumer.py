"""RabbitMQ event consumer worker for MaintOps Notification Service.

Consumes versioned events from notification.events, validates envelope and payload
contracts, computes canonical full-envelope SHA-256 fingerprints, stages notification
jobs, and enforces manual ACK only after durable database commits.
"""

from __future__ import annotations

import asyncio
import json
import logging
import signal
from typing import Any

import aio_pika
from aio_pika.abc import (
    AbstractChannel,
    AbstractConnection,
    AbstractIncomingMessage,
    AbstractQueue,
)
from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import NotificationSettings, get_notification_settings
from app.core.exceptions import EventPayloadMismatchError
from app.core.logging import setup_logging
from app.database.session import dispose_engine, get_session_factory
from app.events.mapper import (
    map_event_to_in_app_notifications,
    map_event_to_notification_jobs,
)
from app.events.schemas import (
    SUPPORTED_EVENT_PAYLOAD_MAP,
    EventEnvelope,
    parse_raw_event_payload,
)
from app.modules.notifications.repository import NotificationRepository

logger = logging.getLogger("app.workers.event_consumer")


class NotificationEventConsumer:
    """Robust, supervised RabbitMQ event consumer for Notification Service."""

    def __init__(
        self,
        settings: NotificationSettings | None = None,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
    ) -> None:
        self.settings = settings or get_notification_settings()
        self.session_factory = session_factory or get_session_factory(self.settings)
        self._connection: AbstractConnection | None = None
        self._channel: AbstractChannel | None = None
        self._queue: AbstractQueue | None = None
        self._consumer_tag: str | None = None
        self._shutdown_event = asyncio.Event()
        self._session_error_event = asyncio.Event()
        self._is_running = False
        self._active_tasks: set[asyncio.Task[Any]] = set()

    async def start(self) -> None:
        """Start the consumer worker supervisor loop."""
        self._is_running = True
        logger.info(
            "Starting Notification Service Event Consumer (queue=%s, prefetch=%d)",
            self.settings.consumer_queue_name,
            self.settings.consumer_prefetch_count,
        )

        while self._is_running and not self._shutdown_event.is_set():
            try:
                await self._run_consumer_session()
            except asyncio.CancelledError:
                logger.info("Consumer loop cancelled; initiating shutdown.")
                break
            except Exception as exc:
                if self._shutdown_event.is_set():
                    break
                logger.error(
                    "Consumer session encountered error: %s. Reconnecting in %.1fs...",
                    type(exc).__name__,
                    self.settings.consumer_reconnect_delay_seconds,
                )
                await self._cleanup()
                await asyncio.sleep(self.settings.consumer_reconnect_delay_seconds)

        await self._cleanup()
        logger.info("Notification Service Event Consumer stopped cleanly.")

    async def stop(self) -> None:
        """Signal consumer to stop gracefully and release resources."""
        logger.info("Initiating graceful shutdown of Event Consumer...")
        self._is_running = False
        self._shutdown_event.set()

        # Cancel consumer tag so no new messages are delivered
        if self._queue and self._consumer_tag:
            try:
                await self._queue.cancel(self._consumer_tag)
                logger.info("Cancelled AMQP consumer tag %s", self._consumer_tag)
            except Exception as exc:
                logger.debug("Error cancelling consumer tag during shutdown: %s", exc)

        # Wait for in-flight tasks to complete within timeout
        if self._active_tasks:
            logger.info("Waiting for %d in-flight processing tasks...", len(self._active_tasks))
            _done, pending = await asyncio.wait(
                self._active_tasks,
                timeout=self.settings.consumer_shutdown_timeout_seconds,
            )
            for t in pending:
                t.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)

        await self._cleanup()

    async def _cleanup(self) -> None:
        """Close AMQP channels, connections and dispose db engine."""
        if self._channel and not self._channel.is_closed:
            try:
                await self._channel.close()
            except Exception:
                pass
        if self._connection and not self._connection.is_closed:
            try:
                await self._connection.close()
            except Exception:
                pass
        self._channel = None
        self._connection = None
        self._queue = None
        self._consumer_tag = None

    async def _run_consumer_session(self) -> None:
        """Establish connection, declare queue, and consume messages until disconnect."""
        logger.info("Connecting to RabbitMQ at %s...", self.settings.safe_amqp_repr())
        self._connection = await aio_pika.connect(
            self.settings.amqp_url,
            client_properties={
                "connection_name": "notification-service-consumer",
                "service": "notification-service",
            },
        )
        self._channel = await self._connection.channel()
        await self._channel.set_qos(prefetch_count=self.settings.consumer_prefetch_count)

        # Retrieve/declare existing queue with DLQ arguments
        self._queue = await self._channel.declare_queue(
            self.settings.consumer_queue_name,
            durable=True,
            arguments={
                "x-dead-letter-exchange": "cmms.dlx",
                "x-dead-letter-routing-key": "notification.events.dlq",
            },
        )

        # Consume messages using callback
        self._consumer_tag = await self._queue.consume(
            self._on_message_callback,
            no_ack=False,
        )

        logger.info(
            "Consumer session established on queue %s. Ready to process messages.",
            self.settings.consumer_queue_name,
        )

        self._session_error_event.clear()
        connection_closed_event = asyncio.Event()

        def _on_amqp_closed(sender: Any, exc: Any = None) -> None:
            logger.warning("AMQP connection or channel closed: %s", exc)
            connection_closed_event.set()

        self._connection.close_callbacks.add(_on_amqp_closed)
        self._channel.close_callbacks.add(_on_amqp_closed)

        # Keep session alive until shutdown, connection loss, or session error
        shutdown_task = asyncio.create_task(self._shutdown_event.wait())
        error_task = asyncio.create_task(self._session_error_event.wait())
        conn_closed_task = asyncio.create_task(connection_closed_event.wait())
        try:
            _done, pending = await asyncio.wait(
                [shutdown_task, error_task, conn_closed_task],
                return_when=asyncio.FIRST_COMPLETED,
            )
            for t in pending:
                t.cancel()
        finally:
            if not shutdown_task.done():
                shutdown_task.cancel()
            if not error_task.done():
                error_task.cancel()
            if not conn_closed_task.done():
                conn_closed_task.cancel()

        if self._session_error_event.is_set():
            raise TransientDatabaseError("Consumer session terminated due to database failure")

        if connection_closed_event.is_set() and not self._shutdown_event.is_set():
            raise ConnectionError(
                "RabbitMQ connection or channel closed by broker or network outage"
            )

    async def _on_message_callback(self, message: AbstractIncomingMessage) -> None:
        """Async callback dispatched by aio-pika for incoming deliveries."""
        if self._shutdown_event.is_set():
            await message.nack(requeue=True)
            return

        task = asyncio.create_task(self.handle_message(message))
        self._active_tasks.add(task)
        task.add_done_callback(self._active_tasks.discard)

        try:
            await task
        except TransientDatabaseError:
            logger.error("Persistent DB failure. Triggering supervisor reconnect to requeue.")
            self._session_error_event.set()
            if self._channel and not self._channel.is_closed:
                try:
                    await self._channel.close()
                except Exception:
                    pass

    async def handle_message(self, message: AbstractIncomingMessage) -> None:
        """Validate, classify, persist, and acknowledge or reject an incoming message.

        Rejection to DLQ rules (requeue=False):
        - Malformed JSON.
        - Invalid envelope structure.
        - Routing key / event type mismatch.
        - Message ID / event_id mismatch.
        - Known event type with unsupported version.
        - Known event type with invalid payload schema.
        - Event ID duplicate with different envelope fingerprint.

        Acknowledgement rules:
        - Exact duplicate with matching fingerprint: ACK.
        - Valid but unhandled event type: persist as IGNORED, commit, ACK.
        - Supported valid event: persist inbox + stage jobs, commit, ACK.
        """
        routing_key = message.routing_key or ""
        msg_id = message.message_id

        # 1. Decode raw JSON body
        try:
            raw_body = json.loads(message.body.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            logger.error("Malformed JSON on routing key %s. Rejecting to DLQ.", routing_key)
            await message.reject(requeue=False)
            return

        if not isinstance(raw_body, dict):
            logger.error("Message body is not a JSON object. Rejecting to DLQ.")
            await message.reject(requeue=False)
            return

        # 2. Validate standard event envelope
        try:
            envelope: EventEnvelope[Any] = EventEnvelope.model_validate(raw_body)
        except ValidationError as exc:
            logger.error(
                "Event envelope validation failed on %s: %s. Rejecting to DLQ.",
                routing_key,
                exc.error_count(),
            )
            await message.reject(requeue=False)
            return

        event_id_str = str(envelope.event_id)

        # 3. Verify routing key and event_type agreement
        if routing_key and routing_key != envelope.event_type:
            logger.error(
                "Routing key mismatch: routing_key='%s' != event_type='%s'. Rejecting to DLQ.",
                routing_key,
                envelope.event_type,
            )
            await message.reject(requeue=False)
            return

        # 4. Verify message_id agreement if header was provided
        if msg_id and msg_id != event_id_str:
            logger.error(
                "AMQP message_id mismatch: message_id='%s' != event_id='%s'. Rejecting to DLQ.",
                msg_id,
                event_id_str,
            )
            await message.reject(requeue=False)
            return

        # 5. Check supported event version
        expected_version = 2 if envelope.event_type.endswith(".v2") else 1
        if envelope.event_version != expected_version:
            logger.error(
                "Unsupported event version %d for %s (expected %d). Rejecting to DLQ.",
                envelope.event_version,
                envelope.event_type,
                expected_version,
            )
            await message.reject(requeue=False)
            return

        # 6. Validate payload and map jobs
        is_supported = envelope.event_type in SUPPORTED_EVENT_PAYLOAD_MAP
        jobs_data: list[dict[str, Any]] = []
        in_app_data: list[dict[str, Any]] = []

        if is_supported:
            try:
                typed_payload = parse_raw_event_payload(envelope.event_type, envelope.payload)
                typed_envelope = envelope.model_copy(update={"payload": typed_payload})
                jobs_data = map_event_to_notification_jobs(typed_envelope)
                in_app_data = map_event_to_in_app_notifications(typed_envelope)
            except (ValidationError, ValueError) as exc:
                logger.error(
                    "Payload validation failed for %s (%s): %s. Rejecting to DLQ.",
                    event_id_str,
                    envelope.event_type,
                    str(exc),
                )
                await message.reject(requeue=False)
                return

        # 7. Persist atomically to database with transient retry loop
        inbox_status = "PROCESSED" if is_supported else "IGNORED"

        try:
            await self._persist_with_retry(
                envelope=envelope,
                jobs_data=jobs_data,
                in_app_data=in_app_data,
                inbox_status=inbox_status,
            )
        except EventPayloadMismatchError:
            logger.error(
                "Event %s fingerprint mismatch detected during persistence. Rejecting to DLQ.",
                event_id_str,
            )
            await message.reject(requeue=False)
            return
        except TransientDatabaseError:
            logger.error(
                "Database unavailable after retries for %s. Leaving unacked for requeue.",
                event_id_str,
            )
            raise

        # 8. Acknowledge message only after successful transaction commit
        await message.ack()
        logger.info(
            "Event %s acknowledged (type=%s, jobs_staged=%d, status=%s)",
            event_id_str,
            envelope.event_type,
            len(jobs_data),
            inbox_status,
        )

    async def _persist_with_retry(
        self,
        envelope: EventEnvelope[Any],
        jobs_data: list[dict[str, Any]],
        inbox_status: str,
        in_app_data: list[dict[str, Any]] | None = None,
    ) -> None:
        """Persist inbox event and notification jobs with bounded exponential backoff."""
        max_retries = self.settings.consumer_max_retries
        backoff = self.settings.consumer_retry_backoff_seconds

        for attempt in range(1, max_retries + 1):
            try:
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.record_inbox_and_jobs_atomic(
                        event_id=envelope.event_id,
                        event_type=envelope.event_type,
                        event_version=envelope.event_version,
                        producer=envelope.producer,
                        aggregate_type=envelope.aggregate_type,
                        aggregate_id=envelope.aggregate_id,
                        payload=envelope.payload
                        if isinstance(envelope.payload, dict)
                        else envelope.payload.model_dump(mode="json"),
                        organization_id=envelope.organization_id,
                        correlation_id=envelope.correlation_id,
                        occurred_at=envelope.occurred_at,
                        status=inbox_status,
                        jobs_data=jobs_data,
                        in_app_data=in_app_data,
                    )
                return
            except EventPayloadMismatchError:
                raise
            except (OperationalError, DBAPIError) as db_err:
                logger.warning(
                    "Database operational error on event %s (attempt %d/%d): %s",
                    envelope.event_id,
                    attempt,
                    max_retries,
                    type(db_err).__name__,
                )
                if attempt < max_retries:
                    await asyncio.sleep(backoff * (2 ** (attempt - 1)))
                else:
                    raise TransientDatabaseError(
                        f"Database unavailable after {max_retries} attempts"
                    ) from db_err


class TransientDatabaseError(Exception):
    """Raised when database retries are exhausted to trigger safe reconnect."""


async def run_consumer() -> None:
    """Entry point for standalone event consumer worker process."""
    settings = get_notification_settings()
    setup_logging(settings.log_level, settings.service_name)
    consumer = NotificationEventConsumer(settings)

    loop = asyncio.get_running_loop()
    active_sig_tasks: set[asyncio.Task[None]] = set()

    def handle_signal() -> None:
        logger.info("Received termination signal.")
        task = asyncio.create_task(consumer.stop())
        active_sig_tasks.add(task)
        task.add_done_callback(active_sig_tasks.discard)

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, handle_signal)
        except NotImplementedError:
            pass

    try:
        await consumer.start()
    finally:
        await dispose_engine()


if __name__ == "__main__":
    import sys

    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(run_consumer())
