"""RabbitMQ Publisher Adapter for PM Scheduler with Publisher Confirms and Mandatory Routing."""

from __future__ import annotations

import json
import logging
from typing import TYPE_CHECKING, Any
from uuid import UUID

import aio_pika
from aio_pika import DeliveryMode, Message
from aio_pika.exceptions import AMQPError, DeliveryError

from app.core.config import PmSettings
from app.events.topology import PRIMARY_EXCHANGE_NAME, setup_pm_rabbitmq_topology

if TYPE_CHECKING:
    from aio_pika.abc import AbstractChannel, AbstractExchange, AbstractRobustConnection

logger = logging.getLogger(__name__)


class PmMessagingError(Exception):
    """Base error for PM Scheduler RabbitMQ publishing failures."""


class PmBrokerConnectionError(PmMessagingError):
    """Raised when connecting to or publishing via RabbitMQ fails."""


class PmMessageRoutingError(PmMessagingError):
    """Raised when a mandatory event cannot be routed to any bound queue."""


class PmRabbitMQPublisher:
    """Async RabbitMQ publisher mirroring main-backend's durable confirmation contract."""

    def __init__(self, settings: PmSettings) -> None:
        self._settings = settings
        self._connection: AbstractRobustConnection | None = None
        self._channel: AbstractChannel | None = None
        self._exchange: AbstractExchange | None = None

    async def connect(self) -> None:
        """Establish a robust RabbitMQ connection, confirm channel, and declare topology."""
        if self._connection and not self._connection.is_closed:
            return
        try:
            logger.info(
                "Connecting PM publisher to RabbitMQ: %s",
                self._settings.safe_rabbitmq_repr,
            )
            self._connection = await aio_pika.connect_robust(self._settings.amqp_url)
            self._channel = await self._connection.channel(publisher_confirms=True)
            await setup_pm_rabbitmq_topology(self._channel)
            self._exchange = await self._channel.get_exchange(PRIMARY_EXCHANGE_NAME)
            logger.info("PM publisher connected with publisher confirms enabled")
        except Exception as exc:
            await self.close()
            raise PmBrokerConnectionError(f"Failed to connect to RabbitMQ: {exc}") from exc

    async def publish_event(
        self,
        *,
        event_id: UUID,
        event_type: str,
        payload_envelope: dict[str, Any],
        correlation_id: str | None = None,
    ) -> None:
        """Publish a persistent JSON event with ``mandatory=True`` and broker confirmation."""
        if not self._exchange or not self._channel or self._channel.is_closed:
            await self.connect()
        assert self._exchange is not None

        body = json.dumps(payload_envelope, default=str).encode("utf-8")
        message = Message(
            body=body,
            content_type="application/json",
            delivery_mode=DeliveryMode.PERSISTENT,
            message_id=str(event_id),
            correlation_id=correlation_id,
            type=event_type,
            app_id="pm-scheduler",
        )
        try:
            await self._exchange.publish(
                message,
                routing_key=event_type,
                mandatory=True,
                timeout=10.0,
            )
        except DeliveryError as exc:
            raise PmMessageRoutingError(
                f"Event {event_id} ({event_type}) returned unroutable by broker: {exc}"
            ) from exc
        except (AMQPError, OSError, TimeoutError) as exc:
            raise PmBrokerConnectionError(
                f"Broker error publishing event {event_id} ({event_type}): {exc}"
            ) from exc

    async def close(self) -> None:
        """Close AMQP channel and connection gracefully."""
        if self._channel and not self._channel.is_closed:
            try:
                await self._channel.close()
            except Exception as exc:
                logger.warning("Error closing PM publisher channel: %s", exc)
        if self._connection and not self._connection.is_closed:
            try:
                await self._connection.close()
            except Exception as exc:
                logger.warning("Error closing PM publisher connection: %s", exc)
        self._channel = None
        self._exchange = None
        self._connection = None
