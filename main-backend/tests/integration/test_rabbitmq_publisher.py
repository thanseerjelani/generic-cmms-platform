"""Integration tests for live RabbitMQ publisher, topology, and routing."""

from __future__ import annotations

import asyncio
import json
import os
from typing import Any
from uuid import uuid4

import aio_pika
import httpx
import pytest

from app.core.config import get_settings
from app.events.publisher import RabbitMQPublisher, UnroutableMessageError
from app.events.topology import (
    DLQ_ROUTING_KEY,
    DLX_EXCHANGE_NAME,
    NOTIFICATION_DLQ_NAME,
    NOTIFICATION_QUEUE_NAME,
    PRIMARY_EXCHANGE_NAME,
    setup_rabbitmq_topology,
)


@pytest.fixture
def amqp_url() -> str:
    settings = get_settings()
    # Connect to localhost port 5672 on host
    return (
        f"amqp://{settings.rabbitmq_user}:{settings.rabbitmq_password}"
        f"@127.0.0.1:{settings.rabbitmq_port}/%2f"
    )


@pytest.fixture
def rabbitmq_mgmt_url() -> tuple[str, tuple[str, str]]:
    settings = get_settings()
    port = getattr(settings, "rabbitmq_mgmt_port", None) or os.getenv("RABBITMQ_MGMT_PORT", "15672")
    url = f"http://127.0.0.1:{port}/api"
    auth = (settings.rabbitmq_user, settings.rabbitmq_password)
    return url, auth


@pytest.mark.asyncio
async def test_rabbitmq_topology_declaration(amqp_url: str) -> None:
    connection = await aio_pika.connect_robust(amqp_url)
    async with connection:
        channel = await connection.channel(publisher_confirms=True)
        # 1. Declare topology
        await setup_rabbitmq_topology(channel)

        # 2. Verify exchange and queue can be inspected
        exchange = await channel.get_exchange(PRIMARY_EXCHANGE_NAME)
        assert exchange.name == PRIMARY_EXCHANGE_NAME

        dlx = await channel.get_exchange(DLX_EXCHANGE_NAME)
        assert dlx.name == DLX_EXCHANGE_NAME

        queue = await channel.get_queue(NOTIFICATION_QUEUE_NAME)
        assert queue.name == NOTIFICATION_QUEUE_NAME
        assert queue.arguments is not None
        assert queue.arguments.get("x-dead-letter-exchange") == DLX_EXCHANGE_NAME
        assert queue.arguments.get("x-dead-letter-routing-key") == DLQ_ROUTING_KEY

        dlq = await channel.get_queue(NOTIFICATION_DLQ_NAME)
        assert dlq.name == NOTIFICATION_DLQ_NAME


@pytest.mark.asyncio
async def test_publish_confirmed_and_persisted(amqp_url: str) -> None:
    # Purge queue first so FIFO starts fresh
    init_conn = await aio_pika.connect_robust(amqp_url)
    async with init_conn:
        ch = await init_conn.channel()
        await setup_rabbitmq_topology(ch)
        q = await ch.get_queue(NOTIFICATION_QUEUE_NAME)
        await q.purge()

    publisher = RabbitMQPublisher(amqp_url)
    await publisher.connect()

    event_id = uuid4()
    routing_key = "user.invited.v1"
    envelope = {
        "event_id": str(event_id),
        "event_type": routing_key,
        "event_version": 1,
        "producer": "main-backend",
        "aggregate_type": "user_invitation",
        "aggregate_id": "test-aggregate-1",
        "payload": {"recipient_email": "confirmed@example.com"},
    }

    try:
        # Publish to cmms.events
        await publisher.publish_event(
            event_id=event_id,
            event_type=routing_key,
            payload_envelope=envelope,
            correlation_id="corr-test-1",
        )
    finally:
        await publisher.close()

    # Now verify message arrived in notification.events queue
    connection = await aio_pika.connect_robust(amqp_url)
    async with connection:
        channel = await connection.channel()
        queue = await channel.get_queue(NOTIFICATION_QUEUE_NAME)
        incoming_message = await queue.get(timeout=5.0)

        assert incoming_message is not None
        await incoming_message.ack()

        assert incoming_message.message_id == str(event_id)
        assert incoming_message.correlation_id == "corr-test-1"
        assert incoming_message.delivery_mode == aio_pika.DeliveryMode.PERSISTENT

        data = json.loads(incoming_message.body.decode("utf-8"))
        assert data["event_id"] == str(event_id)
        assert data["payload"]["recipient_email"] == "confirmed@example.com"


@pytest.mark.asyncio
async def test_unroutable_message_raises_unroutable_error(amqp_url: str) -> None:
    publisher = RabbitMQPublisher(amqp_url)
    await publisher.connect()

    unbound_key = "unbound.random.routing.key.v1"
    event_id = uuid4()
    envelope = {"event_id": str(event_id), "test": "unroutable"}

    try:
        # mandatory=True must raise UnroutableMessageError when routing key has no bound queue
        with pytest.raises(UnroutableMessageError):
            await publisher.publish_event(
                event_id=event_id,
                event_type=unbound_key,
                payload_envelope=envelope,
            )
    finally:
        await publisher.close()


@pytest.mark.asyncio
async def test_notification_dlq_has_no_wildcard_binding(
    amqp_url: str,
    rabbitmq_mgmt_url: tuple[str, tuple[str, str]],
) -> None:
    """Verify notification.events.dlq is bound strictly to DLQ_ROUTING_KEY with no # wildcard."""
    conn = await aio_pika.connect_robust(amqp_url)
    async with conn:
        channel = await conn.channel()
        await setup_rabbitmq_topology(channel)

    base_url, auth = rabbitmq_mgmt_url
    async with httpx.AsyncClient() as http_client:
        resp = await http_client.get(
            f"{base_url}/queues/%2f/{NOTIFICATION_DLQ_NAME}/bindings",
            auth=auth,
            timeout=5.0,
        )
        assert resp.status_code == 200
        bindings = resp.json()

        dlx_bindings = [
            b for b in bindings if b.get("source") == DLX_EXCHANGE_NAME
        ]
        assert len(dlx_bindings) == 1, (
            f"Expected exactly 1 binding from {DLX_EXCHANGE_NAME}, got {dlx_bindings}"
        )
        assert dlx_bindings[0]["routing_key"] == DLQ_ROUTING_KEY
        # Explicitly confirm no wildcard '#' exists
        wildcard_bindings = [b for b in dlx_bindings if b.get("routing_key") == "#"]
        assert len(wildcard_bindings) == 0, (
            "Wildcard '#' binding must not exist on notification DLQ."
        )


@pytest.mark.asyncio
async def test_dead_letter_routing_to_notification_dlq(amqp_url: str) -> None:
    """Verify that rejected messages from notification.events reach notification.events.dlq,

    while unrelated dead-letter messages do NOT enter notification.events.dlq.
    """
    conn = await aio_pika.connect_robust(amqp_url)
    async with conn:
        channel = await conn.channel(publisher_confirms=True)
        await setup_rabbitmq_topology(channel)

        queue = await channel.get_queue(NOTIFICATION_QUEUE_NAME)
        dlq = await channel.get_queue(NOTIFICATION_DLQ_NAME)
        await queue.purge()
        await dlq.purge()

        dlx = await channel.get_exchange(DLX_EXCHANGE_NAME)
        primary = await channel.get_exchange(PRIMARY_EXCHANGE_NAME)

        # 1. Publish to notification.events
        event_id = uuid4()
        msg_body = json.dumps({"event_id": str(event_id), "type": "test.dead_letter"}).encode()
        message = aio_pika.Message(
            body=msg_body,
            message_id=str(event_id),
            delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
        )
        await primary.publish(message, routing_key="user.invited.v1", mandatory=True)

        # 2. Consume from notification.events and REJECT with requeue=False (triggers DLX)
        incoming = await queue.get(timeout=5.0)
        assert incoming is not None
        assert incoming.message_id == str(event_id)
        await incoming.reject(requeue=False)

        # 3. Verify message arrived in notification.events.dlq with dead-letter headers
        dead_lettered = None
        for _ in range(25):
            try:
                dead_lettered = await dlq.get(timeout=1.0)
                break
            except aio_pika.exceptions.QueueEmpty:
                await asyncio.sleep(0.1)

        assert dead_lettered is not None, "Dead-letter message did not arrive in DLQ"
        assert dead_lettered.message_id == str(event_id)
        # Check x-death header populated by RabbitMQ
        headers = dead_lettered.headers or {}
        assert "x-death" in headers
        x_death_any: Any = headers["x-death"]
        assert isinstance(x_death_any, list) and len(x_death_any) > 0
        death_entry: Any = x_death_any[0]
        assert isinstance(death_entry, dict)
        assert death_entry.get("queue") == NOTIFICATION_QUEUE_NAME
        assert death_entry.get("reason") == "rejected"
        await dead_lettered.ack()

        # 4. Verify an unrelated service dead-letter message does NOT enter notification.events.dlq
        unrelated_msg = aio_pika.Message(
            body=b'{"unrelated": true}',
            delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
        )
        # Publish directly to cmms.dlx with unrelated routing key
        await dlx.publish(unrelated_msg, routing_key="other_service.events.dlq")

        # dlq should remain empty
        with pytest.raises(aio_pika.exceptions.QueueEmpty):
            await dlq.get(timeout=1.0, fail=True)
