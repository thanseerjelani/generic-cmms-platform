"""End-to-end integration tests for transactional outbox and business event emission."""

from __future__ import annotations

import json

import aio_pika
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.events.models import OutboxEvent
from app.events.publisher import RabbitMQPublisher
from app.events.topology import NOTIFICATION_QUEUE_NAME
from app.workers.outbox_publisher import OutboxPublisherWorker
from tests.api.test_access_control import _setup_active_admin


@pytest.fixture
def session_factory() -> async_sessionmaker[AsyncSession]:
    settings = get_settings()
    engine = create_async_engine(
        f"postgresql+psycopg://postgres:postgres@{settings.postgres_host}:{settings.postgres_port}/cmms_test",
        echo=False,
    )
    return async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


@pytest.mark.anyio
async def test_organization_setup_and_invitation_outbox_events_lifecycle(
    real_db_client: AsyncClient,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    settings = get_settings()

    # 1. Complete initial administrator registration and organization finalization
    admin = await _setup_active_admin(real_db_client)
    admin_token = admin["token"]

    # 2. Verify that setup finalization produced:
    #    - organization.setup_completed.v2
    #    - user.welcome.v2
    async with session_factory() as session:
        stmt = (
            select(OutboxEvent)
            .where(
                OutboxEvent.event_type.in_(["organization.setup_completed.v2", "user.welcome.v2"])
            )
            .order_by(OutboxEvent.created_at.asc())
        )
        res = await session.execute(stmt)
        setup_events = list(res.scalars().all())

        assert len(setup_events) == 2
        event_types = {e.event_type for e in setup_events}
        assert "organization.setup_completed.v2" in event_types
        assert "user.welcome.v2" in event_types

        for e in setup_events:
            assert e.status == "PENDING"
            assert e.published_at is None
            if e.event_type == "organization.setup_completed.v2":
                assert e.payload["organization_name"] == "Access Control Facility"
                assert "initial_admin_email" in e.payload
            elif e.event_type == "user.welcome.v2":
                assert e.payload["recipient_email"] == "admin@access-test.com"
                assert e.payload["display_name"] == "Admin User"

    # 3. Perform a user invitation operation
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "full_name": "Technician Alice",
            "email": "alice.tech@facility.example.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    invitation_id = inv_data["id"]

    # 4. Verify user.invited.v2 event in outbox
    async with session_factory() as session:
        stmt = select(OutboxEvent).where(
            OutboxEvent.event_type == "user.invited.v2",
            OutboxEvent.aggregate_id == str(invitation_id),
        )
        res = await session.execute(stmt)
        invite_event = res.scalar_one_or_none()

        assert invite_event is not None
        assert invite_event.status == "PENDING"
        assert invite_event.payload["recipient_email"] == "alice.tech@facility.example.com"
        assert invite_event.payload["invitation_id"] == invitation_id
        assert "encrypted_token" in invite_event.payload
        assert invite_event.payload["organization_name"] == "Access Control Facility"
        assert invite_event.payload["inviter_display_name"] == "Admin User"

        # CRITICAL SECURITY CHECK: Raw tokens must never appear in outbox payload or metadata
        payload_str = json.dumps(invite_event.payload)
        metadata_str = json.dumps(invite_event.metadata_)
        assert "raw_token" not in payload_str
        assert "dev_raw_token" not in payload_str
        assert "raw_token" not in metadata_str

    # 5. Execute OutboxPublisherWorker cycle against live RabbitMQ
    amqp_url = (
        f"amqp://{settings.rabbitmq_user}:{settings.rabbitmq_password}"
        f"@127.0.0.1:{settings.rabbitmq_port}/%2f"
    )
    publisher = RabbitMQPublisher(amqp_url)
    await publisher.connect()

    worker = OutboxPublisherWorker(
        session_factory=session_factory,
        publisher=publisher,
        settings=settings,
        worker_id="test-publisher-worker",
    )

    try:
        published_count = await worker.process_cycle()
        assert published_count >= 3  # At least the 3 events produced in this test
    finally:
        await publisher.close()

    # 6. Verify database records transitioned to PUBLISHED
    async with session_factory() as session:
        stmt = select(OutboxEvent).where(
            OutboxEvent.event_type.in_(
                [
                    "organization.setup_completed.v2",
                    "user.welcome.v2",
                    "user.invited.v2",
                ]
            )
        )
        res = await session.execute(stmt)
        published_records = list(res.scalars().all())

        for rec in published_records:
            assert rec.status == "PUBLISHED"
            assert rec.published_at is not None
            assert rec.locked_at is None
            assert rec.locked_by is None
            assert rec.last_error is None

    # 7. Verify messages arrived in RabbitMQ notification.events queue
    connection = await aio_pika.connect_robust(amqp_url)
    async with connection:
        channel = await connection.channel()
        queue = await channel.get_queue(NOTIFICATION_QUEUE_NAME)
        assert queue.declaration_result.message_count >= 3

        # Drain and inspect at least one message
        msg = await queue.get(timeout=5.0)
        assert msg is not None
        await msg.ack()
        assert msg.delivery_mode == aio_pika.DeliveryMode.PERSISTENT
        assert msg.message_id is not None
