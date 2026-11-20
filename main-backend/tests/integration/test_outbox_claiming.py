"""Integration tests for outbox worker claiming, concurrency, and lease recovery."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.events.models import OutboxEvent
from app.events.outbox import enqueue_outbox_event
from app.events.publisher import RabbitMQPublisher
from app.events.schemas import EventEnvelope, UserInvitedV1Payload
from app.workers.outbox_publisher import OutboxPublisherWorker


@pytest.fixture
def session_factory() -> async_sessionmaker[AsyncSession]:
    settings = get_settings()
    engine = create_async_engine(
        f"postgresql+psycopg://postgres:postgres@{settings.postgres_host}:{settings.postgres_port}/cmms_test",
        echo=False,
    )
    return async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


@pytest.mark.asyncio
async def test_concurrent_claiming_skip_locked(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    settings = get_settings()
    # 1. Seed 6 events
    event_ids = []
    async with session_factory() as session:
        for i in range(6):
            inv_id = uuid4()
            envelope = EventEnvelope(
                event_type="user.invited.v1",
                aggregate_type="user_invitation",
                aggregate_id=str(inv_id),
                payload=UserInvitedV1Payload(
                    invitation_id=inv_id,
                    invited_user_id=uuid4(),
                    recipient_email=f"worker_test_{i}@example.com",
                    invited_by_user_id=uuid4(),
                    organization_id=uuid4(),
                    expires_at=datetime.now(timezone.utc),
                ),
            )
            rec = enqueue_outbox_event(session, envelope)
            event_ids.append(rec.id)
        await session.commit()

    # 2. Setup 2 workers with batch_size=3
    worker1 = OutboxPublisherWorker(
        session_factory=session_factory,
        publisher=RabbitMQPublisher("amqp://dummy"),
        settings=settings,
        worker_id="worker-1",
    )
    worker1.batch_size = 3

    worker2 = OutboxPublisherWorker(
        session_factory=session_factory,
        publisher=RabbitMQPublisher("amqp://dummy"),
        settings=settings,
        worker_id="worker-2",
    )
    worker2.batch_size = 3

    # Run claim concurrently
    batch1, batch2 = await asyncio.gather(
        worker1.claim_batch(),
        worker2.claim_batch(),
    )

    claimed_ids1 = {e.id for e in batch1}
    claimed_ids2 = {e.id for e in batch2}

    # Verify disjoint claiming (no overlapping claims)
    assert claimed_ids1.isdisjoint(claimed_ids2)
    assert len(claimed_ids1) <= 3
    assert len(claimed_ids2) <= 3


@pytest.mark.asyncio
async def test_expired_lease_recovery(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    settings = get_settings()
    inv_id = uuid4()
    envelope = EventEnvelope(
        event_type="user.invited.v1",
        aggregate_type="user_invitation",
        aggregate_id=str(inv_id),
        payload=UserInvitedV1Payload(
            invitation_id=inv_id,
            invited_user_id=uuid4(),
            recipient_email="lease_recovery@example.com",
            invited_by_user_id=uuid4(),
            organization_id=uuid4(),
            expires_at=datetime.now(timezone.utc),
        ),
    )

    # 1. Insert and artificially set to PROCESSING with expired lease
    async with session_factory() as session:
        rec = enqueue_outbox_event(session, envelope)
        await session.flush()
        # Set locked_at in the past (60 seconds ago)
        past_time = datetime.now(timezone.utc) - timedelta(seconds=60)
        stmt = (
            update(OutboxEvent)
            .where(OutboxEvent.id == rec.id)
            .values(status="PROCESSING", locked_at=past_time, locked_by="dead-worker")
        )
        await session.execute(stmt)
        await session.commit()
        event_id = rec.id

    # 2. Run lease recovery
    worker = OutboxPublisherWorker(
        session_factory=session_factory,
        publisher=RabbitMQPublisher("amqp://dummy"),
        settings=settings,
        worker_id="worker-healthy",
    )
    worker.lease_seconds = 30  # 30 seconds threshold
    recovered_count = await worker.recover_expired_leases()

    assert recovered_count >= 1

    # 3. Verify event is back to PENDING and lock cleared
    async with session_factory() as session:
        stmt = select(OutboxEvent).where(OutboxEvent.id == event_id)
        res = await session.execute(stmt)
        event = res.scalar_one()
        assert event.status == "PENDING"
        assert event.locked_at is None
        assert event.locked_by is None
