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

CORE_WORK_ORDER_COMMANDS_QUEUE_NAME = "core.work_order_commands"
CORE_WORK_ORDER_COMMANDS_DLQ_NAME = "core.work_order_commands.dlq"
CORE_WORK_ORDER_COMMANDS_DLQ_ROUTING_KEY = "core.work_order_commands.dlq"

PM_CORE_EVENTS_QUEUE_NAME = "pm.core_events"
PM_CORE_EVENTS_DLQ_NAME = "pm.core_events.dlq"
PM_CORE_EVENTS_DLQ_ROUTING_KEY = "pm.core_events.dlq"

NOTIFICATION_ROUTING_KEYS: tuple[str, ...] = (
    "user.invited.v1",
    "user.welcome.v1",
    "organization.setup_completed.v1",
    "user.invited.v2",
    "user.welcome.v2",
    "organization.setup_completed.v2",
    "work_order.assigned.v1",
    "work_order.approved.v1",
    "work_order.started.v1",
    "work_order.held.v1",
    "work_order.resumed.v1",
    "work_order.completed.v1",
    "work_order.verified.v1",
    "work_order.closed.v1",
    "work_order.cancelled.v1",
    "work_order.overdue.v1",
    "pm.assignment.activated.v1",
    "inventory.stock_request.created.v1",
    "inventory.stock_request.approved.v1",
    "inventory.stock_request.rejected.v1",
    "inventory.stock_request.returned.v1",
    "inventory.stock_request.collected.v1",
    "inventory.tool_issue.reported.v1",
    "inventory.tool_issue.accepted.v1",
    "inventory.tool_issue.rejected.v1",
)

CORE_WORK_ORDER_COMMAND_ROUTING_KEYS: tuple[str, ...] = (
    "pm.work_order.create.requested.v1",
    "pm.work_order.create.requested.v2",
)

PM_CORE_EVENT_ROUTING_KEYS: tuple[str, ...] = (
    "work_order.pm_created.v1",
    "work_order.pm_generation_rejected.v1",
    "work_order.pm_verified.v1",
    "work_order.pm_closed.v1",
    "work_order.pm_cancelled.v1",
)


async def setup_rabbitmq_topology(channel: AbstractChannel) -> None:
    """Declare exchanges, queues, and bindings idempotently.

    Topology:
    1. Primary topic exchange: ``cmms.events`` (durable)
    2. Dead-letter topic exchange: ``cmms.dlx`` (durable)
    3. ``notification.events`` + ``notification.events.dlq`` (preserved untouched)
    4. ``core.work_order_commands`` + ``core.work_order_commands.dlq`` bound to
       ``pm.work_order.create.requested.v1``
    5. ``pm.core_events`` + ``pm.core_events.dlq`` bound to Core PM Work Order
       lifecycle events (created, rejected, verified, closed, cancelled)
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

    core_wo_dlq = await channel.declare_queue(
        CORE_WORK_ORDER_COMMANDS_DLQ_NAME,
        durable=True,
    )
    await core_wo_dlq.bind(dlx_exchange, routing_key=CORE_WORK_ORDER_COMMANDS_DLQ_ROUTING_KEY)

    core_wo_queue = await channel.declare_queue(
        CORE_WORK_ORDER_COMMANDS_QUEUE_NAME,
        durable=True,
        arguments={
            "x-dead-letter-exchange": DLX_EXCHANGE_NAME,
            "x-dead-letter-routing-key": CORE_WORK_ORDER_COMMANDS_DLQ_ROUTING_KEY,
        },
    )
    for key in CORE_WORK_ORDER_COMMAND_ROUTING_KEYS:
        await core_wo_queue.bind(primary_exchange, routing_key=key)

    pm_events_dlq = await channel.declare_queue(
        PM_CORE_EVENTS_DLQ_NAME,
        durable=True,
    )
    await pm_events_dlq.bind(dlx_exchange, routing_key=PM_CORE_EVENTS_DLQ_ROUTING_KEY)

    pm_events_queue = await channel.declare_queue(
        PM_CORE_EVENTS_QUEUE_NAME,
        durable=True,
        arguments={
            "x-dead-letter-exchange": DLX_EXCHANGE_NAME,
            "x-dead-letter-routing-key": PM_CORE_EVENTS_DLQ_ROUTING_KEY,
        },
    )
    for key in PM_CORE_EVENT_ROUTING_KEYS:
        await pm_events_queue.bind(primary_exchange, routing_key=key)

    logger.info(
        "RabbitMQ topology declared: exchange=%s, dlx=%s, queues=[%s, %s, %s]",
        PRIMARY_EXCHANGE_NAME,
        DLX_EXCHANGE_NAME,
        NOTIFICATION_QUEUE_NAME,
        CORE_WORK_ORDER_COMMANDS_QUEUE_NAME,
        PM_CORE_EVENTS_QUEUE_NAME,
    )
