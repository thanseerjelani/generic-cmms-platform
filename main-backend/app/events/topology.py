"""RabbitMQ Topology Declarations for MaintOps.

Declares exchanges, queues, and bindings idempotently.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from aio_pika import ExchangeType

if TYPE_CHECKING:
    from aio_pika.abc import AbstractChannel

logger = logging.getLogger(__name__)

PRIMARY_EXCHANGE_NAME = "cmms.events"
DLX_EXCHANGE_NAME = "cmms.dlx"
NOTIFICATION_QUEUE_NAME = "notification.events"
NOTIFICATION_DLQ_NAME = "notification.events.dlq"
DLQ_ROUTING_KEY = "notification.events.dlq"

NOTIFICATION_ROUTING_KEYS: tuple[str, ...] = (
    "user.invited.v1",
    "user.welcome.v1",
    "organization.setup_completed.v1",
    "user.invited.v2",
    "user.welcome.v2",
    "organization.setup_completed.v2",
)


async def setup_rabbitmq_topology(channel: AbstractChannel) -> None:
    """Declare exchanges, queues, and bindings idempotently.

    Topology:
    1. Primary topic exchange: cmms.events (durable)
    2. Dead-letter topic exchange: cmms.dlx (durable)
    3. Dead-letter queue: notification.events.dlq (durable) bound to cmms.dlx
       with exact routing key notification.events.dlq.
    4. Notification queue: notification.events (durable, dlx=cmms.dlx,
       dlq_routing_key=notification.events.dlq) bound to cmms.events
       for initial notification routing keys.
    """
    primary_exchange = await channel.declare_exchange(
        PRIMARY_EXCHANGE_NAME,
        type=ExchangeType.TOPIC,
        durable=True,
    )
    dlx_exchange = await channel.declare_exchange(
        DLX_EXCHANGE_NAME,
        type=ExchangeType.TOPIC,
        durable=True,
    )

    dlq = await channel.declare_queue(
        NOTIFICATION_DLQ_NAME,
        durable=True,
    )
    await dlq.bind(dlx_exchange, routing_key=DLQ_ROUTING_KEY)

    notification_queue = await channel.declare_queue(
        NOTIFICATION_QUEUE_NAME,
        durable=True,
        arguments={
            "x-dead-letter-exchange": DLX_EXCHANGE_NAME,
            "x-dead-letter-routing-key": DLQ_ROUTING_KEY,
        },
    )

    for key in NOTIFICATION_ROUTING_KEYS:
        await notification_queue.bind(primary_exchange, routing_key=key)

    logger.info(
        "RabbitMQ topology declared: exchange=%s, dlx=%s, queue=%s",
        PRIMARY_EXCHANGE_NAME,
        DLX_EXCHANGE_NAME,
        NOTIFICATION_QUEUE_NAME,
    )
