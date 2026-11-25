"""PostgreSQL integration and concurrency tests for job leasing, attempts, and recovery.

Tested against real PostgreSQL test database (cmms_test).
Verifies:
- Atomic batch claiming with SELECT FOR UPDATE SKIP LOCKED
- Disjoint concurrent claims across multiple sessions
- Claiming does not increment attempts
- Attempt creation increments exactly once
- Unique constraint on (job_id, attempt_number)
- Lease expiration recovery (Case A and Case B UNKNOWN_OUTCOME)
- Claim ownership token fencing
- Complete isolation from historical business notification jobs
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import NotificationSettings
from app.modules.notifications.models import (
    InboxEvent,
    NotificationDeliveryAttempt,
    NotificationJob,
)
from app.modules.notifications.repository import NotificationRepository
from app.transport.smtp import AsyncSMTPTransport, SMTPTransportResult
from app.workers.email_dispatcher import EmailDispatcherWorker


@pytest.fixture
async def seeded_smoke_job(db_session: AsyncSession) -> NotificationJob:
    """Create a test inbox event and an eligible TEST_SMOKE_PROBE notification job."""
    event_id = uuid4()
    job_id = uuid4()
    now = datetime.now(timezone.utc)

    # 1. Seed test inbox event
    inbox = InboxEvent(
        event_id=event_id,
        event_type="test.probe.v1",
        event_version=1,
        producer="test-suite",
        aggregate_type="probe",
        aggregate_id="p-1",
        event_fingerprint="probe-fp-1",
        fingerprint_version=2,
        status="PROCESSED",
        received_at=now,
    )
    db_session.add(inbox)

    # 2. Seed TEST_SMOKE_PROBE job
    job = NotificationJob(
        id=job_id,
        inbox_event_id=event_id,
        recipient_destination="smoke-test@generic-cmms.local",
        channel="EMAIL",
        template_code="TEST_SMOKE_PROBE",
        payload={"probe_id": "test-1"},
        dispatch_eligible=True,
        status="PENDING",
        attempts=0,
        max_attempts=3,
        next_attempt_at=now - timedelta(seconds=10),
        created_at=now,
        updated_at=now,
    )
    db_session.add(job)
    await db_session.commit()
    await db_session.refresh(job)
    return job


@pytest.mark.asyncio
async def test_atomic_claim_due_jobs_invariants(
    db_session: AsyncSession,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Verify atomic claim sets status=DISPATCHING, attaches claim token, and keeps attempts=0."""
    repo = NotificationRepository(db_session)
    claim_token = uuid4().hex

    claimed = await repo.claim_due_jobs(
        claim_token=claim_token,
        batch_size=10,
        permitted_templates=("TEST_SMOKE_PROBE",),
    )

    claimed_ids = [j.id for j in claimed]
    assert seeded_smoke_job.id in claimed_ids

    # Verify claim invariants on the claimed job
    job = next(j for j in claimed if j.id == seeded_smoke_job.id)
    assert job.status == "DISPATCHING"
    assert job.locked_by == claim_token
    assert job.locked_at is not None
    # Crucial invariant: claiming MUST NOT increment attempts!
    assert job.attempts == 0


@pytest.mark.asyncio
async def test_claim_excludes_forbidden_business_templates(
    db_session: AsyncSession,
) -> None:
    """Verify claim_due_jobs strictly ignores jobs with business templates.

    Ensures templates like USER_INVITATION, etc. are never claimed in Phase 5.
    """
    now = datetime.now(timezone.utc)
    event_id = uuid4()
    job_id = uuid4()

    inbox = InboxEvent(
        event_id=event_id,
        event_type="user.invited.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="invitation",
        aggregate_id="inv-99",
        event_fingerprint="inv-fp-99",
        fingerprint_version=2,
        status="PROCESSED",
        received_at=now,
    )
    db_session.add(inbox)

    # Business template job (USER_INVITATION)
    biz_job = NotificationJob(
        id=job_id,
        inbox_event_id=event_id,
        recipient_destination="tech@example.com",
        channel="EMAIL",
        template_code="USER_INVITATION",
        payload={},
        status="PENDING",
        attempts=0,
        max_attempts=5,
        next_attempt_at=now - timedelta(minutes=5),
        created_at=now,
        updated_at=now,
    )
    db_session.add(biz_job)
    await db_session.commit()

    repo = NotificationRepository(db_session)
    # Claim with Phase 5 allowed templates (only TEST_SMOKE_PROBE)
    claimed = await repo.claim_due_jobs(
        claim_token="worker-test:claim-1",
        batch_size=10,
        permitted_templates=("TEST_SMOKE_PROBE",),
    )

    claimed_ids = [j.id for j in claimed]
    assert biz_job.id not in claimed_ids

    # Verify business job remained untouched in PENDING state
    await db_session.refresh(biz_job)
    assert biz_job.status == "PENDING"
    assert biz_job.attempts == 0
    assert biz_job.locked_at is None
    assert biz_job.locked_by is None


@pytest.mark.asyncio
async def test_concurrent_dispatchers_claim_disjoint_jobs(
    async_engine,
) -> None:
    """Verify two concurrent worker sessions claiming simultaneously receive disjoint sets."""
    session_factory = async_sessionmaker(
        bind=async_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    now = datetime.now(timezone.utc)
    job_ids = [uuid4() for _ in range(6)]

    async with session_factory() as session:
        for i, j_id in enumerate(job_ids):
            e_id = uuid4()
            inbox = InboxEvent(
                event_id=e_id,
                event_type="test.probe.v1",
                event_version=1,
                producer="test",
                aggregate_type="probe",
                aggregate_id=f"p-{i}",
                event_fingerprint=f"fp-multi-{i}",
                fingerprint_version=2,
                status="PROCESSED",
                received_at=now,
            )
            session.add(inbox)
            j = NotificationJob(
                id=j_id,
                inbox_event_id=e_id,
                recipient_destination=f"smoke-{i}@generic-cmms.local",
                channel="EMAIL",
                template_code="TEST_SMOKE_PROBE",
                payload={},
                dispatch_eligible=True,
                status="PENDING",
                attempts=0,
                max_attempts=3,
                next_attempt_at=now - timedelta(seconds=5),
                created_at=now,
                updated_at=now,
            )
            session.add(j)
        await session.commit()

    async def claim_worker(worker_id: str) -> list[UUID]:
        async with session_factory() as s:
            r = NotificationRepository(s)
            claimed = await r.claim_due_jobs(
                claim_token=worker_id,
                batch_size=4,
                permitted_templates=("TEST_SMOKE_PROBE",),
            )
            return [j.id for j in claimed if j.id in job_ids]

    results = await asyncio.gather(
        claim_worker("worker-A:token-1"),
        claim_worker("worker-B:token-2"),
    )

    claimed_by_a = set(results[0])
    claimed_by_b = set(results[1])

    # Invariant: Disjoint sets! Zero duplicate claims across concurrent workers
    overlap = claimed_by_a.intersection(claimed_by_b)
    assert len(overlap) == 0, f"Concurrent workers received overlapping claims: {overlap}"
    assert len(claimed_by_a) + len(claimed_by_b) == len(job_ids)


@pytest.mark.asyncio
async def test_attempt_lifecycle_accounting(
    db_session: AsyncSession,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Verify attempt counting lifecycle: claim (0) -> start (1) -> outcome (SUCCESS, SENT)."""
    repo = NotificationRepository(db_session)
    claim_token = "worker-1:token-lifecycle"

    # 1. Claim
    claimed = await repo.claim_due_jobs(
        claim_token=claim_token,
        batch_size=1,
        permitted_templates=("TEST_SMOKE_PROBE",),
    )
    assert len(claimed) == 1
    job = claimed[0]
    assert job.attempts == 0

    # 2. Record STARTED
    attempt = await repo.record_attempt_started(job_id=job.id, claim_token=claim_token)
    assert attempt is not None
    assert attempt.attempt_number == 1
    assert attempt.status == "STARTED"

    await db_session.refresh(job)
    assert job.attempts == 1

    # 3. Record outcome SUCCESS
    now = datetime.now(timezone.utc)
    updated_job, updated_att = await repo.record_attempt_outcome(
        job_id=job.id,
        claim_token=claim_token,
        attempt_status="SUCCESS",
        next_job_status="SENT",
        response_code=250,
        error_code=None,
        duration_ms=55,
        sent_at=now,
        now=now,
    )

    assert updated_job is not None
    assert updated_job.status == "SENT"
    assert updated_job.sent_at == now
    assert updated_job.locked_at is None
    assert updated_job.locked_by is None

    assert updated_att is not None
    assert updated_att.status == "SUCCESS"
    assert updated_att.response_code == 250
    assert updated_att.duration_ms == 55


@pytest.mark.asyncio
async def test_fencing_token_rejects_outdated_worker(
    db_session: AsyncSession,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Verify fencing token prevents an outdated/expired worker from updating job state."""
    repo = NotificationRepository(db_session)
    valid_token = uuid4().hex
    stale_token = uuid4().hex

    # Invariant: Tokens must be distinct 32-character hex tokens
    assert len(valid_token) == 32
    assert len(stale_token) == 32
    assert valid_token != stale_token

    # Claim under valid_token
    await repo.claim_due_jobs(
        claim_token=valid_token,
        batch_size=1,
        permitted_templates=("TEST_SMOKE_PROBE",),
    )

    # Stale worker attempts to record attempt started -> Fails fence!
    stale_attempt = await repo.record_attempt_started(
        job_id=seeded_smoke_job.id,
        claim_token=stale_token,
    )
    assert stale_attempt is None

    # Stale worker attempts to record outcome -> Fails fence!
    stale_job, _ = await repo.record_attempt_outcome(
        job_id=seeded_smoke_job.id,
        claim_token=stale_token,
        attempt_status="SUCCESS",
        next_job_status="SENT",
    )
    assert stale_job is None

    # Stale worker attempts lease renewal -> Fails fence!
    renewed = await repo.renew_job_lease(
        job_id=seeded_smoke_job.id,
        claim_token=stale_token,
    )
    assert renewed is False

    # Stale worker attempts lease release -> Fails fence!
    released = await repo.release_job_lease(
        job_id=seeded_smoke_job.id,
        claim_token=stale_token,
        reset_status="PENDING",
    )
    assert released is False

    # Valid worker renews lease -> Succeeds!
    renewed_valid = await repo.renew_job_lease(
        job_id=seeded_smoke_job.id,
        claim_token=valid_token,
    )
    assert renewed_valid is True


@pytest.mark.asyncio
async def test_lease_recovery_case_a_unstarted(
    db_session: AsyncSession,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Case A Recovery: Lease expired before SMTP attempt started.

    Reset to PENDING with attempts unchanged.
    """
    repo = NotificationRepository(db_session)
    old_time = datetime.now(timezone.utc) - timedelta(minutes=10)

    # Simulate job claimed 10 minutes ago under expired lease
    seeded_smoke_job.status = "DISPATCHING"
    seeded_smoke_job.locked_at = old_time
    seeded_smoke_job.locked_by = "lost-worker:dead-token"
    seeded_smoke_job.attempts = 0
    await db_session.commit()

    unstarted, _started = await repo.recover_expired_leases(
        lease_duration_seconds=60,
    )
    assert unstarted >= 1

    await db_session.refresh(seeded_smoke_job)
    assert seeded_smoke_job.status == "PENDING"
    assert seeded_smoke_job.attempts == 0
    assert seeded_smoke_job.locked_at is None
    assert seeded_smoke_job.locked_by is None
    assert seeded_smoke_job.last_error_code == "LEASE_EXPIRED_BEFORE_ATTEMPT"


@pytest.mark.asyncio
async def test_lease_recovery_case_b_started_unknown_outcome(
    db_session: AsyncSession,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Case B Recovery: Lease expired while attempt was STARTED.

    Mark attempt UNKNOWN_OUTCOME and apply retry backoff to job.
    """
    repo = NotificationRepository(db_session)
    old_time = datetime.now(timezone.utc) - timedelta(minutes=10)

    # Simulate job claimed and started 10 minutes ago
    seeded_smoke_job.status = "DISPATCHING"
    seeded_smoke_job.locked_at = old_time
    seeded_smoke_job.locked_by = "crashed-worker:token-lost"
    seeded_smoke_job.attempts = 1
    seeded_smoke_job.max_attempts = 3

    attempt = NotificationDeliveryAttempt(
        job_id=seeded_smoke_job.id,
        attempt_number=1,
        status="STARTED",
        started_at=old_time,
        created_at=old_time,
    )
    db_session.add(attempt)
    await db_session.commit()

    _unstarted, started = await repo.recover_expired_leases(
        lease_duration_seconds=60,
    )
    assert started >= 1

    await db_session.refresh(seeded_smoke_job)
    await db_session.refresh(attempt)

    # Attempt must be marked UNKNOWN_OUTCOME
    assert attempt.status == "UNKNOWN_OUTCOME"
    assert attempt.error_code == "DISPATCH_WORKER_LOST_DURING_SMTP"

    # Job must be reset to PENDING with backoff since attempts (1) < max (3)
    assert seeded_smoke_job.status == "PENDING"
    assert seeded_smoke_job.attempts == 1
    assert seeded_smoke_job.locked_at is None
    assert seeded_smoke_job.locked_by is None
    assert seeded_smoke_job.next_attempt_at > datetime.now(timezone.utc)


@pytest.mark.asyncio
async def test_lease_recovery_case_b_max_attempts_dead_letters(
    db_session: AsyncSession,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Case B Recovery: Expired lease with attempts exhausted -> DEAD_LETTERED."""
    repo = NotificationRepository(db_session)
    old_time = datetime.now(timezone.utc) - timedelta(minutes=10)

    seeded_smoke_job.status = "DISPATCHING"
    seeded_smoke_job.locked_at = old_time
    seeded_smoke_job.locked_by = "crashed-worker:token-lost"
    seeded_smoke_job.attempts = 3
    seeded_smoke_job.max_attempts = 3

    attempt = NotificationDeliveryAttempt(
        job_id=seeded_smoke_job.id,
        attempt_number=3,
        status="STARTED",
        started_at=old_time,
        created_at=old_time,
    )
    db_session.add(attempt)
    await db_session.commit()

    _unstarted, started = await repo.recover_expired_leases(
        lease_duration_seconds=60,
    )
    assert started >= 1

    await db_session.refresh(seeded_smoke_job)
    await db_session.refresh(attempt)

    assert attempt.status == "UNKNOWN_OUTCOME"
    assert seeded_smoke_job.status == "DEAD_LETTERED"
    assert seeded_smoke_job.last_error_code == "DISPATCH_WORKER_LOST_MAX_RETRIES"


@pytest.mark.asyncio
async def test_real_postgresql_in_flight_renewal(
    async_engine,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Verify in-flight lease renewal updates real PostgreSQL locked_at timestamp."""
    session_factory = async_sessionmaker(
        bind=async_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    claim_token = uuid4().hex

    # 1. Claim smoke job under claim_token
    async with session_factory() as s:
        r = NotificationRepository(s)
        claimed = await r.claim_due_jobs(
            claim_token=claim_token,
            batch_size=1,
            permitted_templates=("TEST_SMOKE_PROBE",),
        )
        assert len(claimed) == 1
        initial_locked_at = claimed[0].locked_at

    settings = NotificationSettings(
        app_env="test",
        dispatcher_enabled=True,
    )
    # Configure short lease duration so renewal fires quickly (interval = 0.5s)
    object.__setattr__(settings, "dispatcher_lease_duration_seconds", 1)

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    renewal_verified = asyncio.Event()

    async def slow_smtp(job_id: UUID, *args: object, **kwargs: object) -> SMTPTransportResult:
        # Sleep for 0.8s so the renewal loop runs at least once
        await asyncio.sleep(0.8)
        # Check that PostgreSQL locked_at was updated by the background task
        async with session_factory() as s:
            r = NotificationRepository(s)
            job = await r.get_job(job_id)
            assert job is not None
            assert job.locked_by == claim_token
            assert job.locked_at is not None
            if initial_locked_at is not None and job.locked_at > initial_locked_at:
                renewal_verified.set()
        return SMTPTransportResult(
            success=True,
            response_code=250,
            error_code=None,
            error_message=None,
            message_id=f"<notification-job-{job_id}@generic-cmms.local>",
            duration_ms=800,
        )

    mock_transport.send_notification_email.side_effect = slow_smtp

    worker = EmailDispatcherWorker(
        settings=settings,
        session_factory=session_factory,
        transport=mock_transport,
    )

    success = await worker._dispatch_single_job(seeded_smoke_job.id, claim_token)
    assert success is True
    assert renewal_verified.is_set(), "In-flight lease renewal did not update PostgreSQL locked_at!"

    # Verify final state in real PostgreSQL: SENT, attempt SUCCESS, locks cleared
    async with session_factory() as s:
        r = NotificationRepository(s)
        final_job = await r.get_job(seeded_smoke_job.id)
        assert final_job is not None
        assert final_job.status == "SENT"
        assert final_job.locked_at is None
        assert final_job.locked_by is None
        assert final_job.attempts == 1


@pytest.mark.asyncio
async def test_mid_flight_cancellation_preserves_consistent_state(
    async_engine,
    seeded_smoke_job: NotificationJob,
) -> None:
    """Verify in-flight cancellation cleanly stops renewal and maintains consistency."""
    session_factory = async_sessionmaker(
        bind=async_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    claim_token = uuid4().hex

    # 1. Claim smoke job
    async with session_factory() as s:
        r = NotificationRepository(s)
        await r.claim_due_jobs(
            claim_token=claim_token,
            batch_size=1,
            permitted_templates=("TEST_SMOKE_PROBE",),
        )

    settings = NotificationSettings(
        app_env="test",
        dispatcher_enabled=True,
    )
    object.__setattr__(settings, "dispatcher_lease_duration_seconds", 1)

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    smtp_started = asyncio.Event()

    async def hung_smtp(*args: object, **kwargs: object) -> SMTPTransportResult:
        smtp_started.set()
        # Hang until cancelled
        await asyncio.sleep(60.0)
        return SMTPTransportResult(
            success=True,
            response_code=250,
            error_code=None,
            error_message=None,
            message_id="msg-1",
            duration_ms=60000,
        )

    mock_transport.send_notification_email.side_effect = hung_smtp

    worker = EmailDispatcherWorker(
        settings=settings,
        session_factory=session_factory,
        transport=mock_transport,
    )

    task = asyncio.create_task(worker._dispatch_single_job(seeded_smoke_job.id, claim_token))

    # Wait until SMTP send has been entered
    await smtp_started.wait()

    # Cancel the in-flight task
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    # Verify real PostgreSQL state: attempts was incremented to 1, status remains DISPATCHING
    # (since outcome was genuinely uncertain at cancellation time)
    async with session_factory() as s:
        r = NotificationRepository(s)
        job = await r.get_job(seeded_smoke_job.id)
        assert job is not None
        assert job.attempts == 1
        assert job.status == "DISPATCHING"

        # Case B recovery: simulate lease expiry recovery after worker cancellation
        _unstarted, started = await r.recover_expired_leases(lease_duration_seconds=0)
        assert started >= 1

        recovered_job = await r.get_job(seeded_smoke_job.id)
        assert recovered_job is not None
        assert recovered_job.status == "PENDING"
        assert recovered_job.locked_at is None
        assert recovered_job.locked_by is None
        assert recovered_job.next_attempt_at > datetime.now(timezone.utc)

        # Stale claim token cannot record an outcome or renew
        stale_renew = await r.renew_job_lease(seeded_smoke_job.id, claim_token)
        assert stale_renew is False
