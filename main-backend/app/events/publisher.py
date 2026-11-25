"""RabbitMQ asynchronous publisher using aio-pika with publisher confirms and mandatory routing."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import aio_pika
import aiormq.exceptions
from aio_pika import DeliveryMode, Message
from aio_pika.abc import (
    AbstractChannel,
    AbstractExchange,
    AbstractRobustConnection,
)
from aio_pika.exceptions import DeliveryError

from app.events.topology import PRIMARY_EXCHANGE_NAME, setup_rabbitmq_topology

logger = logging.getLogger(__name__)


class MessagingError(Exception):
    """Base exception for messaging failures."""


class UnroutableMessageError(MessagingError):
    """Raised when an AMQP message is rejected or unroutable (Basic.Return)."""


class BrokerConnectionError(MessagingError):
    """Raised when connecting to RabbitMQ fails."""


class RabbitMQPublisher:
    """RabbitMQ publisher supporting durable messages, confirms, and topology init."""

    def __init__(self, amqp_url: str) -> None:
        self.amqp_url = amqp_url
        self._connection: AbstractRobustConnection | None = None
        self._channel: AbstractChannel | None = None
        self._exchange: AbstractExchange | None = None

    @property
    def is_connected(self) -> bool:
        return (
            self._connection is not None
            and not self._connection.is_closed
            and self._channel is not None
            and not self._channel.is_closed
        )

    async def connect(self) -> None:
        """Connect to RabbitMQ with robust automatic reconnection and publisher confirms."""
        try:
            self._connection = await aio_pika.connect_robust(self.amqp_url)
            self._channel = await self._connection.channel(
                publisher_confirms=True,
                on_return_raises=True,
            )
            await setup_rabbitmq_topology(self._channel)
            self._exchange = await self._channel.get_exchange(PRIMARY_EXCHANGE_NAME)
            logger.info("Connected to RabbitMQ and verified topology on %s", PRIMARY_EXCHANGE_NAME)
        except Exception as exc:
            logger.error("Failed to connect to RabbitMQ broker: %s", exc)
            await self.close()
            raise BrokerConnectionError(f"Failed to connect to RabbitMQ: {exc}") from exc

    async def close(self) -> None:
        """Cleanly close channel and connection."""
        try:
            if self._channel is not None and not self._channel.is_closed:
                await self._channel.close()
        except Exception as exc:
            logger.debug("Error closing channel: %s", exc)
        finally:
            self._channel = None

        try:
            if self._connection is not None and not self._connection.is_closed:
                await self._connection.close()
        except Exception as exc:
            logger.debug("Error closing connection: %s", exc)
        finally:
            self._connection = None
            self._exchange = None

    async def publish_event(
        self,
        event_id: UUID | str,
        event_type: str,
        payload_envelope: dict[str, Any],
        correlation_id: str | None = None,
        headers: dict[str, Any] | None = None,
    ) -> None:
        """Publish an event envelope to cmms.events with publisher confirms and mandatory routing.

        Raises:
            UnroutableMessageError: When RabbitMQ returns the message because no queue was bound.
            BrokerConnectionError: When the publisher is disconnected or the broker fails.
        """
        if not self.is_connected or self._channel is None or self._exchange is None:
            await self.connect()
            if self._exchange is None:
                raise BrokerConnectionError("Exchange unavailable after connect.")

        body = json.dumps(payload_envelope, default=str).encode("utf-8")
        message = Message(
            body=body,
            delivery_mode=DeliveryMode.PERSISTENT,
            message_id=str(event_id),
            correlation_id=correlation_id,
            content_type="application/json",
            content_encoding="utf-8",
            timestamp=datetime.now(timezone.utc),
            headers=headers or {},
        )

        try:
            # mandatory=True ensures Basic.Return is issued if no queue receives the message
            confirmation: Any = await self._exchange.publish(
                message,
                routing_key=event_type,
                mandatory=True,
            )
            # When returned by broker as unroutable, confirmation has Basic.Return delivery
            delivery = getattr(confirmation, "delivery", None)
            if delivery is not None and type(delivery).__name__ == "Return":
                logger.error(
                    "Message returned as unroutable by broker: event_id=%s, routing_key=%s",
                    event_id,
                    event_type,
                )
                raise UnroutableMessageError(
                    f"Message {event_id} was unroutable with routing key '{event_type}'."
                )
        except UnroutableMessageError:
            raise
        except (DeliveryError, aiormq.exceptions.PublishError) as err:
            logger.error(
                "Message delivery rejected or unroutable: event_id=%s, routing_key=%s, error=%s",
                event_id,
                event_type,
                err,
            )
            raise UnroutableMessageError(
                f"Message {event_id} failed delivery with routing key '{event_type}': {err}."
            ) from err
        except Exception as err:
            logger.error("Failed to publish event %s: %s", event_id, err)
            raise BrokerConnectionError(f"Failed to publish event {event_id}: {err}") from err
