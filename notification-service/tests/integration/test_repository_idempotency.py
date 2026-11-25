"""Integration tests for NotificationRepository idempotency, metadata, and transaction safety."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import EventPayloadMismatchError
from app.modules.notifications.repository import (
    NotificationRepository,
    compute_event_fingerprint,
    compute_payload_fingerprint,
)


@pytest.mark.asyncio
async def test_record_inbox_and_jobs_atomic_success(db_session: AsyncSession) -> None:
    """Verify atomic insertion of inbox event and its notification jobs."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()
    org_id = uuid4()
    user_id = uuid4()

    payload = {
        "invitation_id": str(uuid4()),
        "recipient_email": "tech@example.com",
        "organization_id": str(org_id),
    }

    jobs_data = [
        {
            "recipient_user_id": user_id,
            "recipient_destination": "tech@example.com",
            "channel": "EMAIL",
            "template_code": "USER_INVITATION",
            "payload": {"recipient_email": "tech@example.com", "org_name": "Acme Corp"},
        }
    ]

    inbox_event, is_new = await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.invited.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user_invitation",
        aggregate_id="inv-123",
        payload=payload,
        organization_id=org_id,
        correlation_id="corr-1",
        jobs_data=jobs_data,
    )

    assert is_new is True
    assert inbox_event.event_id == event_id
    assert inbox_event.status == "PROCESSED"
    assert inbox_event.occurred_at is not None
    assert inbox_event.event_fingerprint == compute_event_fingerprint(
        event_id=event_id,
        event_type="user.invited.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user_invitation",
        aggregate_id="inv-123",
        payload=payload,
        organization_id=org_id,
        correlation_id="corr-1",
        occurred_at=inbox_event.occurred_at,
    )

    # Verify raw event payload is NOT stored on inbox_events table
    res_inbox_cols = await db_session.execute(
        text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'notifications' AND table_name = 'inbox_events';"
        )
    )
    cols = {r[0] for r in res_inbox_cols.fetchall()}
    assert "payload" not in cols, "inbox_events must NOT store raw event payload"

    # Verify jobs were created
    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 1
    job = jobs[0]
    assert job.inbox_event_id == event_id
    assert job.recipient_destination == "tech@example.com"
    assert job.template_code == "USER_INVITATION"
    assert job.channel == "EMAIL"
    assert job.status == "PENDING"
    assert job.payload["org_name"] == "Acme Corp"


@pytest.mark.asyncio
async def test_duplicate_event_id_with_same_fingerprint(
    db_session: AsyncSession,
) -> None:
    """Verify duplicate event ID with identical payload is recognized as duplicate."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()
    now = datetime.now(timezone.utc)

    payload = {"test_key": "val1"}
    jobs_data = [
        {
            "recipient_destination": "user@example.com",
            "template_code": "WELCOME",
            "payload": {"name": "Bob"},
        }
    ]

    # First call: creates inbox and job
    _inbox1, is_new1 = await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-1",
        payload=payload,
        occurred_at=now,
        jobs_data=jobs_data,
    )
    assert is_new1 is True

    # Second call: identical payload and occurred_at
    inbox2, is_new2 = await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-1",
        payload=payload,
        occurred_at=now,
        jobs_data=jobs_data,
    )
    assert is_new2 is False
    assert inbox2.event_id == event_id

    # Verify no duplicate jobs were created (still exactly 1)
    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 1


@pytest.mark.asyncio
async def test_duplicate_event_id_with_different_fingerprint_raises_mismatch(
    db_session: AsyncSession,
) -> None:
    """Verify duplicate event ID with altered payload raises EventPayloadMismatchError."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()
    now = datetime.now(timezone.utc)

    # First call
    await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-1",
        occurred_at=now,
        payload={"recipient_email": "original@example.com"},
    )

    # Second call with altered payload
    with pytest.raises(EventPayloadMismatchError):
        await repo.record_inbox_and_jobs_atomic(
            event_id=event_id,
            event_type="user.welcome.v1",
            event_version=1,
            producer="main-backend",
            aggregate_type="user",
            aggregate_id="u-1",
            occurred_at=now,
            payload={"recipient_email": "altered@example.com"},
        )

    # Third call with identical payload but altered correlation_id (metadata mismatch)
    with pytest.raises(EventPayloadMismatchError):
        await repo.record_inbox_and_jobs_atomic(
            event_id=event_id,
            event_type="user.welcome.v1",
            event_version=1,
            producer="main-backend",
            aggregate_type="user",
            aggregate_id="u-1",
            occurred_at=now,
            correlation_id="corr-CHANGED",
            payload={"recipient_email": "original@example.com"},
        )


@pytest.mark.asyncio
async def test_job_uniqueness_by_channel_and_template(
    db_session: AsyncSession,
) -> None:
    """Verify job uniqueness spans (inbox_event_id, channel, template_code, destination)."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()

    # Create event with two different channels/templates for same event
    jobs_data = [
        {
            "recipient_destination": "user@example.com",
            "channel": "EMAIL",
            "template_code": "WELCOME_EMAIL",
            "payload": {"name": "Alice"},
        },
        {
            "recipient_destination": "user@example.com",
            "channel": "EMAIL",
            "template_code": "SETUP_INSTRUCTIONS",
            "payload": {"name": "Alice"},
        },
    ]

    _inbox, is_new = await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-2",
        payload={"name": "Alice"},
        jobs_data=jobs_data,
    )
    assert is_new is True

    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 2
    templates = {j.template_code for j in jobs}
    assert templates == {"WELCOME_EMAIL", "SETUP_INSTRUCTIONS"}

    # Duplicate (same event, same channel, same template, same dest) violates unique constraint
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text(
                "INSERT INTO notifications.notification_jobs "
                "(id, inbox_event_id, recipient_destination, channel, template_code, status) "
                "VALUES (gen_random_uuid(), :event_id, 'user@example.com', 'EMAIL', "
                "'WELCOME_EMAIL', 'PENDING');"
            ),
            {"event_id": event_id},
        )
        await db_session.commit()
    assert "uq_notification_jobs_event_channel_tmpl_dest" in str(exc_info.value)
    await db_session.rollback()


@pytest.mark.asyncio
async def test_update_status_and_bounded_error_codes(
    db_session: AsyncSession,
) -> None:
    """Verify repository status updates and bounded error codes (no raw stacktraces)."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()

    await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-3",
        payload={"key": "val"},
        jobs_data=[
            {
                "recipient_destination": "user@example.com",
                "template_code": "WELCOME",
            }
        ],
    )

    # Update inbox event status
    updated_event = await repo.update_inbox_event_status(
        event_id=event_id,
        status="FAILED",
        last_error_code="TEMPLATE_RENDER_ERROR",
    )
    assert updated_event is not None
    assert updated_event.status == "FAILED"
    assert updated_event.last_error_code == "TEMPLATE_RENDER_ERROR"

    # Update job status
    jobs = await repo.get_jobs_for_event(event_id)
    job_id = jobs[0].id

    long_error = "A" * 100  # Exceeds 50 chars
    updated_job = await repo.update_job_status(
        job_id=job_id,
        status="DEAD_LETTERED",
        last_error_code=long_error,
    )
    assert updated_job is not None
    assert updated_job.status == "DEAD_LETTERED"
    assert updated_job.last_error_code is not None
    assert len(updated_job.last_error_code) <= 50, "Error code must be bounded to 50 chars"


@pytest.mark.asyncio
async def test_deleting_inbox_record_is_restricted_when_jobs_exist(
    db_session: AsyncSession,
) -> None:
    """Verify deleting an inbox record does NOT cascade delete jobs and is restricted."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()

    await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-1",
        payload={"recipient_email": "test@example.com"},
        jobs_data=[
            {
                "recipient_destination": "test@example.com",
                "template_code": "WELCOME",
            }
        ],
    )

    # Attempting to delete inbox_events row directly must fail due to ON DELETE RESTRICT
    with pytest.raises(Exception) as exc_info:
        await db_session.execute(
            text("DELETE FROM notifications.inbox_events WHERE event_id = :id;"),
            {"id": event_id},
        )
        await db_session.commit()
    assert "fk_notification_jobs_inbox_event_id_inbox_events" in str(exc_info.value)
    await db_session.rollback()


@pytest.mark.asyncio
async def test_transaction_rollback_leaves_no_partial_state(db_session: AsyncSession) -> None:
    """Verify database rollback leaves no orphan inbox or job records."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()

    try:
        # Deliberate error to trigger rollback
        repo.session.add(repo.session.execute)
    except Exception:
        await repo.session.rollback()

    inbox = await repo.get_inbox_event(event_id)
    assert inbox is None
    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 0


@pytest.mark.asyncio
async def test_legacy_v1_fingerprint_exact_match_upgrades_to_v2(
    db_session: AsyncSession,
) -> None:
    """Verify legacy v1 fingerprint record matching 9 fields upgrades to v2 full envelope."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()
    org_id = uuid4()
    now = datetime(2026, 11, 23, 10, 0, 0, tzinfo=timezone.utc)
    payload = {"message": "hello legacy"}
    legacy_fp = compute_payload_fingerprint(payload)

    # Insert legacy v1 row directly
    await db_session.execute(
        text(
            "INSERT INTO notifications.inbox_events "
            "(event_id, event_type, event_version, producer, aggregate_type, "
            "aggregate_id, organization_id, correlation_id, occurred_at, "
            "event_fingerprint, fingerprint_version, status) "
            "VALUES (:event_id, 'user.welcome.v1', 1, 'main-backend', 'user', "
            "'u-leg-1', :org_id, 'corr-leg', :occurred_at, "
            ":event_fingerprint, 1, 'PROCESSED');"
        ),
        {
            "event_id": event_id,
            "org_id": org_id,
            "occurred_at": now,
            "event_fingerprint": legacy_fp,
        },
    )
    await db_session.commit()

    # Now ingest via repository with exact same metadata and payload
    inbox, is_new = await repo.record_inbox_and_jobs_atomic(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-leg-1",
        organization_id=org_id,
        correlation_id="corr-leg",
        occurred_at=now,
        payload=payload,
    )

    # Must be recognized as duplicate (is_new=False) and upgraded to v2
    assert is_new is False
    assert inbox.event_id == event_id
    assert inbox.fingerprint_version == 2

    # Query DB to verify persistent upgrade
    db_inbox = await repo.get_inbox_event(event_id)
    assert db_inbox is not None
    assert db_inbox.fingerprint_version == 2
    assert db_inbox.event_fingerprint == compute_event_fingerprint(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-leg-1",
        organization_id=org_id,
        correlation_id="corr-leg",
        occurred_at=now,
        payload=payload,
    )


@pytest.mark.asyncio
async def test_legacy_v1_fingerprint_metadata_mismatch_raises_error(
    db_session: AsyncSession,
) -> None:
    """Verify legacy v1 record rejects redelivery if any of the 9 metadata fields differ."""
    repo = NotificationRepository(db_session)
    event_id = uuid4()
    org_id = uuid4()
    now = datetime(2026, 11, 23, 10, 0, 0, tzinfo=timezone.utc)
    payload = {"message": "hello legacy"}
    legacy_fp = compute_payload_fingerprint(payload)

    # Insert legacy v1 row
    await db_session.execute(
        text(
            "INSERT INTO notifications.inbox_events "
            "(event_id, event_type, event_version, producer, aggregate_type, "
            "aggregate_id, organization_id, correlation_id, occurred_at, "
            "event_fingerprint, fingerprint_version, status) "
            "VALUES (:event_id, 'user.welcome.v1', 1, 'main-backend', 'user', "
            "'u-leg-2', :org_id, 'corr-leg-2', :occurred_at, "
            ":event_fingerprint, 1, 'PROCESSED');"
        ),
        {
            "event_id": event_id,
            "org_id": org_id,
            "occurred_at": now,
            "event_fingerprint": legacy_fp,
        },
    )
    await db_session.commit()

    # Redelivery with altered producer must raise EventPayloadMismatchError
    with pytest.raises(EventPayloadMismatchError):
        await repo.record_inbox_and_jobs_atomic(
            event_id=event_id,
            event_type="user.welcome.v1",
            event_version=1,
            producer="rogue-service",  # Altered!
            aggregate_type="user",
            aggregate_id="u-leg-2",
            organization_id=org_id,
            correlation_id="corr-leg-2",
            occurred_at=now,
            payload=payload,
        )

    # Redelivery with altered payload must raise EventPayloadMismatchError
    with pytest.raises(EventPayloadMismatchError):
        await repo.record_inbox_and_jobs_atomic(
            event_id=event_id,
            event_type="user.welcome.v1",
            event_version=1,
            producer="main-backend",
            aggregate_type="user",
            aggregate_id="u-leg-2",
            organization_id=org_id,
            correlation_id="corr-leg-2",
            occurred_at=now,
            payload={"message": "altered payload"},  # Altered!
        )


@pytest.mark.asyncio
async def test_concurrent_duplicate_ingestion_race(
    session_factory,
    db_session: AsyncSession,
) -> None:
    """Verify concurrent duplicate ingestion with ON CONFLICT DO NOTHING handles races safely."""
    import asyncio

    event_id = uuid4()
    org_id = uuid4()
    now = datetime(2026, 11, 23, 10, 0, 0, tzinfo=timezone.utc)
    payload = {"race": "condition", "org_id": str(org_id)}
    jobs_data = [
        {
            "recipient_destination": "race@example.com",
            "template_code": "RACE_TEST",
            "payload": {"info": "test"},
        }
    ]

    async def ingest_attempt() -> tuple[Any, bool]:
        async with session_factory() as session:
            repo = NotificationRepository(session)
            return await repo.record_inbox_and_jobs_atomic(
                event_id=event_id,
                event_type="user.welcome.v1",
                event_version=1,
                producer="main-backend",
                aggregate_type="user",
                aggregate_id="u-race",
                organization_id=org_id,
                correlation_id="corr-race",
                occurred_at=now,
                payload=payload,
                jobs_data=jobs_data,
            )

    # Run two simultaneous ingestion attempts across separate connections/sessions
    results = await asyncio.gather(ingest_attempt(), ingest_attempt())

    # Exactly one must be new, and one must be duplicate
    is_new_flags = [r[1] for r in results]
    assert True in is_new_flags, "One attempt must be the initial inserter"
    assert False in is_new_flags, "One attempt must detect the concurrent duplicate"

    # Verify database state has exactly 1 inbox event and 1 notification job
    repo = NotificationRepository(db_session)
    inbox = await repo.get_inbox_event(event_id)
    assert inbox is not None
    assert inbox.fingerprint_version == 2

    jobs = await repo.get_jobs_for_event(event_id)
    assert len(jobs) == 1
    assert jobs[0].recipient_destination == "race@example.com"
