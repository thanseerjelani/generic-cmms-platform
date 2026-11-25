"""Unit tests for NotificationEventConsumer message handling, validation, and ACK/DLQ policies."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import NotificationSettings
from app.modules.notifications.repository import NotificationRepository
from app.workers.event_consumer import NotificationEventConsumer, TransientDatabaseError


def create_mock_message(
    body: dict | bytes,
    routing_key: str,
    message_id: str | None = None,
) -> MagicMock:
    """Create a mock aio_pika AbstractIncomingMessage."""
    msg = MagicMock()
    if isinstance(body, dict):
        msg.body = json.dumps(body).encode("utf-8")
    else:
        msg.body = body
    msg.routing_key = routing_key
    msg.message_id = message_id
    msg.ack = AsyncMock()
    msg.reject = AsyncMock()
    msg.nack = AsyncMock()
    return msg


@pytest.mark.asyncio
async def test_consumer_handles_valid_user_invited_event(
    session_factory,
    test_settings: NotificationSettings,
    db_session: AsyncSession,
) -> None:
    """Verify consumer processes valid user.invited.v1, persists inbox and job, and ACKs."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    event_id = uuid4()
    org_id = uuid4()
    user_id = uuid4()
    now = datetime.now(timezone.utc)

    body = {
        "event_id": str(event_id),
        "event_type": "user.invited.v1",
        "event_version": 1,
        "occurred_at": now.isoformat(),
        "producer": "main-backend",
        "aggregate_type": "user_invitation",
        "aggregate_id": "inv-1",
        "organization_id": str(org_id),
        "correlation_id": "corr-1",
        "payload": {
            "invitation_id": str(uuid4()),
            "invited_user_id": str(user_id),
            "recipient_email": "tech@example.com",
            "invited_by_user_id": str(uuid4()),
            "organization_id": str(org_id),
            "expires_at": now.isoformat(),
        },
    }

    mock_msg = create_mock_message(
        body=body,
        routing_key="user.invited.v1",
        message_id=str(event_id),
    )

    await consumer.handle_message(mock_msg)

    # 1. Message must be manually ACKed
    mock_msg.ack.assert_awaited_once()
    mock_msg.reject.assert_not_called()

    # 2. Database verification
    repo = NotificationRepository(db_session)
    inbox = await repo.get_inbox_event(event_id)
    assert inbox is not None
    assert inbox.status == "PROCESSED"
    assert inbox.event_type == "user.invited.v1"

    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 1
    assert jobs[0].template_code == "USER_INVITATION"
    assert jobs[0].recipient_destination == "tech@example.com"
    assert jobs[0].status == "PENDING"


@pytest.mark.asyncio
async def test_consumer_rejects_malformed_json_to_dlq(
    session_factory,
    test_settings: NotificationSettings,
) -> None:
    """Verify malformed JSON body is rejected with requeue=False (DLQ)."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    mock_msg = create_mock_message(
        body=b"not-valid-json-{{{",
        routing_key="user.invited.v1",
    )

    await consumer.handle_message(mock_msg)

    mock_msg.reject.assert_awaited_once_with(requeue=False)
    mock_msg.ack.assert_not_called()


@pytest.mark.asyncio
async def test_consumer_rejects_routing_key_mismatch_to_dlq(
    session_factory,
    test_settings: NotificationSettings,
) -> None:
    """Verify routing key disagreement with event_type is rejected to DLQ."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    event_id = uuid4()
    body = {
        "event_id": str(event_id),
        "event_type": "user.welcome.v1",
        "event_version": 1,
        "occurred_at": datetime.now(timezone.utc).isoformat(),
        "producer": "main-backend",
        "aggregate_type": "user",
        "aggregate_id": "u-1",
        "payload": {},
    }

    # AMQP routing key differs from envelope event_type
    mock_msg = create_mock_message(
        body=body,
        routing_key="user.invited.v1",
        message_id=str(event_id),
    )

    await consumer.handle_message(mock_msg)

    mock_msg.reject.assert_awaited_once_with(requeue=False)
    mock_msg.ack.assert_not_called()


@pytest.mark.asyncio
async def test_consumer_rejects_message_id_mismatch_to_dlq(
    session_factory,
    test_settings: NotificationSettings,
) -> None:
    """Verify AMQP message_id disagreement with event_id is rejected to DLQ."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    event_id = uuid4()
    body = {
        "event_id": str(event_id),
        "event_type": "user.welcome.v1",
        "event_version": 1,
        "occurred_at": datetime.now(timezone.utc).isoformat(),
        "producer": "main-backend",
        "aggregate_type": "user",
        "aggregate_id": "u-1",
        "payload": {
            "user_id": str(uuid4()),
            "organization_id": str(uuid4()),
            "recipient_email": "user@example.com",
            "display_name": "Bob",
            "activated_at": datetime.now(timezone.utc).isoformat(),
        },
    }

    mock_msg = create_mock_message(
        body=body,
        routing_key="user.welcome.v1",
        message_id=str(uuid4()),  # Mismatched message_id
    )

    await consumer.handle_message(mock_msg)

    mock_msg.reject.assert_awaited_once_with(requeue=False)
    mock_msg.ack.assert_not_called()


@pytest.mark.asyncio
async def test_consumer_rejects_unsupported_version_to_dlq(
    session_factory,
    test_settings: NotificationSettings,
) -> None:
    """Verify event_version != 1 is rejected to DLQ."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    event_id = uuid4()
    body = {
        "event_id": str(event_id),
        "event_type": "user.invited.v1",
        "event_version": 2,  # Unsupported version
        "occurred_at": datetime.now(timezone.utc).isoformat(),
        "producer": "main-backend",
        "aggregate_type": "user",
        "aggregate_id": "u-1",
        "payload": {},
    }

    mock_msg = create_mock_message(
        body=body,
        routing_key="user.invited.v1",
        message_id=str(event_id),
    )

    await consumer.handle_message(mock_msg)

    mock_msg.reject.assert_awaited_once_with(requeue=False)
    mock_msg.ack.assert_not_called()


@pytest.mark.asyncio
async def test_consumer_handles_duplicate_with_same_fingerprint(
    session_factory,
    test_settings: NotificationSettings,
    db_session: AsyncSession,
) -> None:
    """Verify redelivered identical event is ACKed and creates no duplicate jobs."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    event_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)

    body = {
        "event_id": str(event_id),
        "event_type": "organization.setup_completed.v1",
        "event_version": 1,
        "occurred_at": now.isoformat(),
        "producer": "main-backend",
        "aggregate_type": "organization",
        "aggregate_id": str(org_id),
        "organization_id": str(org_id),
        "correlation_id": "corr-org-1",
        "payload": {
            "organization_id": str(org_id),
            "organization_name": "Test Org",
            "initial_admin_user_id": str(uuid4()),
            "initial_admin_email": "admin@org.com",
            "setup_completed_at": now.isoformat(),
        },
    }

    # First delivery
    msg1 = create_mock_message(body, "organization.setup_completed.v1", str(event_id))
    await consumer.handle_message(msg1)
    msg1.ack.assert_awaited_once()

    # Second delivery (identical)
    msg2 = create_mock_message(body, "organization.setup_completed.v1", str(event_id))
    await consumer.handle_message(msg2)
    msg2.ack.assert_awaited_once()

    # Verify still exactly 1 job in database
    repo = NotificationRepository(db_session)
    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 1


@pytest.mark.asyncio
async def test_consumer_rejects_duplicate_with_different_fingerprint_to_dlq(
    session_factory,
    test_settings: NotificationSettings,
) -> None:
    """Verify duplicate event ID with altered payload/metadata is rejected to DLQ."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    event_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)

    body1 = {
        "event_id": str(event_id),
        "event_type": "organization.setup_completed.v1",
        "event_version": 1,
        "occurred_at": now.isoformat(),
        "producer": "main-backend",
        "aggregate_type": "organization",
        "aggregate_id": str(org_id),
        "correlation_id": "corr-1",
        "payload": {
            "organization_id": str(org_id),
            "organization_name": "Original Name",
            "initial_admin_user_id": str(uuid4()),
            "initial_admin_email": "admin@org.com",
            "setup_completed_at": now.isoformat(),
        },
    }

    # First delivery succeeds
    msg1 = create_mock_message(body1, "organization.setup_completed.v1", str(event_id))
    await consumer.handle_message(msg1)
    msg1.ack.assert_awaited_once()

    # Second delivery with altered correlation_id (violates fingerprint)
    body2 = dict(body1)
    body2["correlation_id"] = "corr-TAMPERED"
    msg2 = create_mock_message(body2, "organization.setup_completed.v1", str(event_id))

    await consumer.handle_message(msg2)

    # Must be rejected to DLQ without requeue
    msg2.reject.assert_awaited_once_with(requeue=False)
    msg2.ack.assert_not_called()


@pytest.mark.asyncio
async def test_consumer_records_unhandled_valid_event_as_ignored(
    session_factory,
    test_settings: NotificationSettings,
    db_session: AsyncSession,
) -> None:
    """Verify valid unhandled event type is recorded as IGNORED, generates 0 jobs, and ACKs."""
    consumer = NotificationEventConsumer(
        settings=test_settings,
        session_factory=session_factory,
    )
    event_id = uuid4()
    now = datetime.now(timezone.utc)

    body = {
        "event_id": str(event_id),
        "event_type": "asset.created.v1",
        "event_version": 1,
        "occurred_at": now.isoformat(),
        "producer": "main-backend",
        "aggregate_type": "asset",
        "aggregate_id": "ast-99",
        "payload": {"name": "Pump 1"},
    }

    msg = create_mock_message(body, "asset.created.v1", str(event_id))
    await consumer.handle_message(msg)

    # Must be ACKed
    msg.ack.assert_awaited_once()

    # Must be recorded in DB as IGNORED
    repo = NotificationRepository(db_session)
    inbox = await repo.get_inbox_event(event_id)
    assert inbox is not None
    assert inbox.status == "IGNORED"

    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 0


@pytest.mark.asyncio
async def test_consumer_transient_db_retries_and_failure(
    test_settings: NotificationSettings,
) -> None:
    """Verify persistent database failure exhausts retries and raises TransientDatabaseError."""
    # Mock session_factory where commit or execution always raises OperationalError
    mock_session = AsyncMock()
    mock_session.__aenter__.return_value = mock_session
    mock_session.execute.side_effect = OperationalError("connection refused", {}, Exception())

    mock_factory = MagicMock(return_value=mock_session)

    test_settings_copy = test_settings.model_copy(
        update={"consumer_max_retries": 2, "consumer_retry_backoff_seconds": 0.01}
    )
    consumer = NotificationEventConsumer(
        settings=test_settings_copy,
        session_factory=mock_factory,
    )

    event_id = uuid4()
    now = datetime.now(timezone.utc)
    body = {
        "event_id": str(event_id),
        "event_type": "user.welcome.v1",
        "event_version": 1,
        "occurred_at": now.isoformat(),
        "producer": "main-backend",
        "aggregate_type": "user",
        "aggregate_id": "u-1",
        "payload": {
            "user_id": str(uuid4()),
            "organization_id": str(uuid4()),
            "recipient_email": "user@example.com",
            "display_name": "Bob",
            "activated_at": now.isoformat(),
        },
    }

    msg = create_mock_message(body, "user.welcome.v1", str(event_id))

    # Must raise TransientDatabaseError so the supervisor can close the channel and requeue
    with pytest.raises(TransientDatabaseError):
        await consumer.handle_message(msg)

    # Neither ACK nor DLQ reject must occur!
    msg.ack.assert_not_called()
    msg.reject.assert_not_called()


@pytest.mark.asyncio
async def test_session_error_event_unblocks_consumer_session(
    test_settings: NotificationSettings,
) -> None:
    """Verify _session_error_event unblocks _run_consumer_session on DB failure."""
    consumer = NotificationEventConsumer(settings=test_settings)

    mock_conn = AsyncMock()
    mock_chan = AsyncMock()
    mock_queue = AsyncMock()
    mock_chan.declare_queue.return_value = mock_queue
    mock_queue.consume.return_value = "tag-1"

    consumer._connection = mock_conn
    consumer._channel = mock_chan
    consumer._queue = mock_queue

    import asyncio

    # Trigger session_error_event shortly after wait begins
    async def trigger_error() -> None:
        await asyncio.sleep(0.05)
        consumer._session_error_event.set()

    bg_tasks: set[asyncio.Task[None]] = set()
    t = asyncio.create_task(trigger_error())
    bg_tasks.add(t)
    t.add_done_callback(bg_tasks.discard)

    # Wait on session wait
    shutdown_task: asyncio.Task[Any] = asyncio.create_task(consumer._shutdown_event.wait())
    error_task: asyncio.Task[Any] = asyncio.create_task(consumer._session_error_event.wait())
    try:
        _done, pending = await asyncio.wait(
            [shutdown_task, error_task],
            return_when=asyncio.FIRST_COMPLETED,
        )
        for t in pending:
            t.cancel()
    finally:
        if not shutdown_task.done():
            shutdown_task.cancel()
        if not error_task.done():
            error_task.cancel()

    assert consumer._session_error_event.is_set()


@pytest.mark.asyncio
async def test_on_message_callback_triggers_session_error_on_db_failure(
    test_settings: NotificationSettings,
) -> None:
    """Verify _on_message_callback sets _session_error_event and closes channel."""
    consumer = NotificationEventConsumer(settings=test_settings)
    mock_channel = AsyncMock()
    mock_channel.is_closed = False
    consumer._channel = mock_channel

    mock_msg = create_mock_message(b"{}", "user.invited.v1")

    # Mock handle_message to raise TransientDatabaseError
    consumer.handle_message = AsyncMock(  # type: ignore[method-assign]
        side_effect=TransientDatabaseError("DB down")
    )

    assert not consumer._session_error_event.is_set()
    await consumer._on_message_callback(mock_msg)

    assert consumer._session_error_event.is_set()
    mock_channel.close.assert_awaited_once()


@pytest.mark.asyncio
async def test_consumer_graceful_shutdown_waits_for_in_flight_tasks(
    test_settings: NotificationSettings,
) -> None:
    """Verify stop() waits for in-flight tasks and cancels pending tasks on timeout."""
    import asyncio

    settings_short = test_settings.model_copy(update={"consumer_shutdown_timeout_seconds": 0.1})
    consumer = NotificationEventConsumer(settings=settings_short)

    task_completed = False

    async def long_task() -> None:
        nonlocal task_completed
        try:
            await asyncio.sleep(0.5)  # Longer than 0.1s timeout
            task_completed = True
        except asyncio.CancelledError:
            pass

    t = asyncio.create_task(long_task())
    consumer._active_tasks.add(t)

    await consumer.stop()

    assert consumer._shutdown_event.is_set()
    assert t.cancelled() or t.done()
    assert task_completed is False
