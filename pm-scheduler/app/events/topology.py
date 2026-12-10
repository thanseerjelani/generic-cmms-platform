"""Idempotent RabbitMQ topology declarations for PM Scheduler <-> Core messaging (Phase 4)."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from aio_pika import ExchangeType

if TYPE_CHECKING:
    from aio_pika.abc import AbstractChannel

logger = logging.getLogger(__name__)

PRIMARY_EXCHANGE_NAME = "cmms.events"
DLX_EXCHANGE_NAME = "cmms.dlx"

CORE_WORK_ORDER_COMMANDS_QUEUE_NAME = "core.work_order_commands"
CORE_WORK_ORDER_COMMANDS_DLQ_NAME = "core.work_order_commands.dlq"
CORE_WORK_ORDER_COMMANDS_DLQ_ROUTING_KEY = "core.work_order_commands.dlq"

PM_CORE_EVENTS_QUEUE_NAME = "pm.core_events"
PM_CORE_EVENTS_DLQ_NAME = "pm.core_events.dlq"
PM_CORE_EVENTS_DLQ_ROUTING_KEY = "pm.core_events.dlq"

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


async def setup_pm_rabbitmq_topology(channel: AbstractChannel) -> None:
    """Declare exchanges, queues, DLQs, and routing bindings idempotently."""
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
        "PM Scheduler RabbitMQ topology declared: exchange=%s, dlx=%s, queues=[%s, %s]",
        PRIMARY_EXCHANGE_NAME,
        DLX_EXCHANGE_NAME,
        CORE_WORK_ORDER_COMMANDS_QUEUE_NAME,
        PM_CORE_EVENTS_QUEUE_NAME,
    )
