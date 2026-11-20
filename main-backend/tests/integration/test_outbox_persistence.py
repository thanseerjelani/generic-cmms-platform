"""Integration tests for transactional outbox persistence against cmms_test."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.events.models import OutboxEvent
from app.events.outbox import enqueue_outbox_event
from app.events.schemas import EventEnvelope, UserInvitedV1Payload


@pytest.fixture
async def db_session() -> AsyncSession:
    settings = get_settings()
    engine = create_async_engine(
        f"postgresql+psycopg://postgres:postgres@{settings.postgres_host}:{settings.postgres_port}/cmms_test",
        echo=False,
    )
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        yield session
    await engine.dispose()


@pytest.mark.asyncio
async def test_outbox_atomic_commit(db_session: AsyncSession) -> None:
    invitation_id = uuid4()
    user_id = uuid4()
    envelope = EventEnvelope(
        event_type="user.invited.v1",
        aggregate_type="user_invitation",
        aggregate_id=str(invitation_id),
        organization_id=None,
        correlation_id="req-123",
        payload=UserInvitedV1Payload(
            invitation_id=invitation_id,
            invited_user_id=user_id,
            recipient_email="test.user@example.com",
            invited_by_user_id=uuid4(),
            organization_id=uuid4(),
            expires_at=datetime.now(timezone.utc),
        ),
    )

    # 1. Enqueue outbox event
    outbox_record = enqueue_outbox_event(db_session, envelope, metadata={"source": "integration_test"})
    await db_session.commit()

    # 2. Query back in clean transaction
    stmt = select(OutboxEvent).where(OutboxEvent.id == outbox_record.id)
    res = await db_session.execute(stmt)
    persisted = res.scalar_one_or_none()

    assert persisted is not None
    assert persisted.status == "PENDING"
    assert persisted.event_type == "user.invited.v1"
    assert persisted.aggregate_type == "user_invitation"
    assert persisted.aggregate_id == str(invitation_id)
    assert persisted.payload["recipient_email"] == "test.user@example.com"
    assert persisted.metadata_ == {"source": "integration_test"}
    assert persisted.correlation_id == "req-123"
    assert persisted.attempts == 0
    assert persisted.published_at is None


@pytest.mark.asyncio
async def test_outbox_atomic_rollback(db_session: AsyncSession) -> None:
    invitation_id = uuid4()
    envelope = EventEnvelope(
        event_type="user.invited.v1",
        aggregate_type="user_invitation",
        aggregate_id=str(invitation_id),
        payload=UserInvitedV1Payload(
            invitation_id=invitation_id,
            invited_user_id=uuid4(),
            recipient_email="rollback@example.com",
            invited_by_user_id=uuid4(),
            organization_id=uuid4(),
            expires_at=datetime.now(timezone.utc),
        ),
    )

    outbox_record = enqueue_outbox_event(db_session, envelope)
    # Simulate transaction rollback
    await db_session.rollback()

    stmt = select(OutboxEvent).where(OutboxEvent.id == outbox_record.id)
    res = await db_session.execute(stmt)
    assert res.scalar_one_or_none() is None
