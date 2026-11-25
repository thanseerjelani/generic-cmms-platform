"""Unit tests for EmailDispatcherWorker lifecycle, template allowlist, and mock SMTP execution."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID, uuid4

import pytest

from app.core.config import NotificationSettings
from app.transport.smtp import AsyncSMTPTransport, SMTPTransportResult
from app.workers.email_dispatcher import EmailDispatcherWorker


@pytest.fixture
def test_dispatcher_settings() -> NotificationSettings:
    """Create test settings with dispatcher enabled and mailpit configured."""
    return NotificationSettings(
        app_env="test",
        dispatcher_enabled=True,
        dispatcher_batch_size=5,
        dispatcher_poll_interval_seconds=0.5,
        dispatcher_lease_duration_seconds=30,
        dispatcher_max_retries=3,
        dispatcher_retry_base_delay_seconds=1.0,
        dispatcher_retry_max_delay_seconds=10.0,
        dispatcher_max_concurrency=3,
        smtp_host="mailpit",
        smtp_port=1025,
        smtp_from_email="notifications@generic-cmms.local",
        smtp_from_name="MaintOps System",
    )


@pytest.mark.asyncio
async def test_dispatcher_disabled_by_default() -> None:
    """Verify that when dispatcher_enabled is False, no claims, SMTP calls, or attempts occur."""
    settings = NotificationSettings(
        app_env="test",
        dispatcher_enabled=False,
    )
    mock_session_factory = MagicMock()
    mock_transport = AsyncMock(spec=AsyncSMTPTransport)

    worker = EmailDispatcherWorker(
        settings=settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    dispatched = await worker.run_once()
    assert dispatched == 0
    # No DB sessions opened
    assert mock_session_factory.call_count == 0
    # No SMTP calls made
    assert mock_transport.send_notification_email.call_count == 0


@pytest.mark.asyncio
async def test_compile_time_template_allowlist_enforcement(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify worker refuses to dispatch jobs with templates outside compile-time allowlist."""
    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)

    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    # Mock a job with a forbidden template outside allowlist
    forbidden_job = MagicMock()
    forbidden_job.id = uuid4()
    forbidden_job.template_code = "WORK_ORDER_ASSIGNED"
    forbidden_job.locked_by = "my-token"

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = forbidden_job

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(forbidden_job.id, "my-token")

    assert success is False
    # SMTP transport must NEVER be invoked for forbidden templates
    assert mock_transport.send_notification_email.call_count == 0


@pytest.mark.asyncio
async def test_local_mode_safety_guard_rejects_external_smtp(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify local app_env strictly pauses processing if SMTP points to an external host."""
    settings = NotificationSettings(
        app_env="staging",  # temporarily allow instantiation
        dispatcher_enabled=True,
    )
    # Mutate to simulate local environment with invalid external SMTP
    object.__setattr__(settings, "app_env", "local")
    object.__setattr__(settings, "smtp_host", "smtp.sendgrid.net")
    object.__setattr__(settings, "smtp_port", 587)

    worker = EmailDispatcherWorker(settings=settings)
    dispatched = await worker.run_once()

    assert dispatched == 0
    assert worker._is_paused is True


@pytest.mark.asyncio
async def test_dispatch_single_job_success_lifecycle(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify full successful dispatch cycle: attempt STARTED -> SMTP 250 -> job SENT."""
    job_id = uuid4()
    claim_token = "worker-1:token-abc"

    mock_job = MagicMock()
    mock_job.id = job_id
    mock_job.template_code = "TEST_SMOKE_PROBE"
    mock_job.locked_by = claim_token
    mock_job.payload = {"probe_id": "test-1"}
    mock_job.max_attempts = 3

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    mock_transport.send_notification_email.return_value = SMTPTransportResult(
        success=True,
        response_code=250,
        error_code=None,
        error_message=None,
        message_id=f"<notification-job-{job_id}@generic-cmms.local>",
        duration_ms=42,
    )

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = mock_job
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.recover_expired_leases.return_value = (0, 0)
    mock_repo.record_attempt_outcome.return_value = (mock_job, mock_attempt)

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(job_id, claim_token)

    assert success is True
    # Verify attempt STARTED was recorded with exact claim token
    mock_repo.record_attempt_started.assert_awaited_once_with(
        job_id=job_id,
        claim_token=claim_token,
    )
    # Verify SMTP adapter was called with local smoke recipient
    mock_transport.send_notification_email.assert_awaited_once()
    call_args = mock_transport.send_notification_email.call_args[1]
    assert call_args["to_email"] == "smoke-test@generic-cmms.local"
    assert "MaintOps SMTP Integration Test" in call_args["subject"]
    # Verify attempt outcome recorded SUCCESS and job SENT
    mock_repo.record_attempt_outcome.assert_awaited_once()
    outcome_args = mock_repo.record_attempt_outcome.call_args[1]
    assert outcome_args["attempt_status"] == "SUCCESS"
    assert outcome_args["next_job_status"] == "SENT"
    assert outcome_args["claim_token"] == claim_token


@pytest.mark.asyncio
async def test_dispatch_single_job_transient_failure_retries(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify transient SMTP failure schedules retry with backoff and preserves attempt."""
    job_id = uuid4()
    claim_token = "worker-1:token-abc"

    mock_job = MagicMock()
    mock_job.id = job_id
    mock_job.template_code = "TEST_SMOKE_PROBE"
    mock_job.locked_by = claim_token
    mock_job.payload = {}
    mock_job.max_attempts = 3

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    mock_transport.send_notification_email.return_value = SMTPTransportResult(
        success=False,
        response_code=421,
        error_code="SMTP_TRANSIENT_FAILURE",
        error_message="Service temporarily unavailable",
        message_id=None,
        duration_ms=10,
    )

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = mock_job
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.recover_expired_leases.return_value = (0, 0)

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(job_id, claim_token)

    assert success is False
    mock_repo.record_attempt_outcome.assert_awaited_once()
    outcome_args = mock_repo.record_attempt_outcome.call_args[1]
    assert outcome_args["attempt_status"] == "TRANSIENT_FAILURE"
    assert outcome_args["next_job_status"] == "PENDING"
    assert outcome_args["next_attempt_at"] is not None


@pytest.mark.asyncio
async def test_dispatch_single_job_permanent_failure_terminates(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify permanent failure transitions job to FAILED without retry."""
    job_id = uuid4()
    claim_token = "worker-1:token-abc"

    mock_job = MagicMock()
    mock_job.id = job_id
    mock_job.template_code = "TEST_SMOKE_PROBE"
    mock_job.locked_by = claim_token
    mock_job.payload = {}
    mock_job.max_attempts = 5

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    mock_transport.send_notification_email.return_value = SMTPTransportResult(
        success=False,
        response_code=550,
        error_code="SMTP_PERMANENT_REJECTION",
        error_message="User unknown",
        message_id=None,
        duration_ms=15,
    )

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = mock_job
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.recover_expired_leases.return_value = (0, 0)

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(job_id, claim_token)

    assert success is False
    mock_repo.record_attempt_outcome.assert_awaited_once()
    outcome_args = mock_repo.record_attempt_outcome.call_args[1]
    assert outcome_args["attempt_status"] == "PERMANENT_FAILURE"
    assert outcome_args["next_job_status"] == "FAILED"
    assert outcome_args.get("next_attempt_at") is None


@pytest.mark.asyncio
async def test_worker_graceful_shutdown() -> None:
    """Verify worker stop signal cancels in-flight tasks and sets shutdown event."""
    worker = EmailDispatcherWorker()
    task = asyncio.create_task(worker.start())

    await asyncio.sleep(0.05)
    assert worker._shutdown_event.is_set() is False

    await worker.stop()
    assert worker._shutdown_event.is_set() is True
    await task


@pytest.mark.asyncio
async def test_claim_token_uses_full_uuid4_hex(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify that each claim cycle generates a full 32-character uuid4.hex fencing token."""
    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session

    mock_repo = AsyncMock()
    mock_repo.recover_expired_leases.return_value = (0, 0)
    mock_repo.claim_due_jobs.return_value = []

    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        await worker.run_once()

    mock_repo.claim_due_jobs.assert_awaited_once()
    token = mock_repo.claim_due_jobs.call_args[1]["claim_token"]
    # Invariant: Must be full 32-character hex, not truncated and not prefixed with worker_id
    assert len(token) == 32
    assert all(c in "0123456789abcdef" for c in token)
    assert token != worker.worker_id


@pytest.mark.asyncio
async def test_in_flight_lease_renewal_during_slow_smtp(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify background lease renewal runs during slow SMTP dispatch and succeeds."""
    job_id = uuid4()
    claim_token = "a" * 32

    # Configure short lease duration so renewal fires quickly
    object.__setattr__(test_dispatcher_settings, "dispatcher_lease_duration_seconds", 0.3)

    mock_job = MagicMock()
    mock_job.id = job_id
    mock_job.template_code = "TEST_SMOKE_PROBE"
    mock_job.locked_by = claim_token
    mock_job.payload = {}
    mock_job.max_attempts = 3

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = mock_job
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.recover_expired_leases.return_value = (0, 0)
    mock_repo.renew_job_lease.return_value = True
    mock_repo.record_attempt_outcome.return_value = (mock_job, mock_attempt)

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)

    async def slow_send(*args: object, **kwargs: object) -> SMTPTransportResult:
        # Simulate SMTP taking longer than the renewal interval
        await asyncio.sleep(0.6)
        return SMTPTransportResult(
            success=True,
            response_code=250,
            error_code=None,
            error_message=None,
            message_id=f"<notification-job-{job_id}@generic-cmms.local>",
            duration_ms=600,
        )

    mock_transport.send_notification_email.side_effect = slow_send

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(job_id, claim_token)

    assert success is True
    # Verify renew_job_lease was invoked at least once during dispatch
    assert mock_repo.renew_job_lease.call_count >= 1
    mock_repo.renew_job_lease.assert_awaited_with(
        job_id=job_id,
        claim_token=claim_token,
    )
    mock_repo.record_attempt_outcome.assert_awaited_once()


@pytest.mark.asyncio
async def test_lease_renewal_failure_aborts_dispatch(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify that if lease renewal fails during SMTP send, outcome recording is aborted."""
    job_id = uuid4()
    claim_token = "b" * 32

    object.__setattr__(test_dispatcher_settings, "dispatcher_lease_duration_seconds", 0.3)

    mock_job = MagicMock()
    mock_job.id = job_id
    mock_job.template_code = "TEST_SMOKE_PROBE"
    mock_job.locked_by = claim_token
    mock_job.payload = {}
    mock_job.max_attempts = 3

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = mock_job
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.recover_expired_leases.return_value = (0, 0)
    # Renewal fails (e.g. lease lost / token mismatch)
    mock_repo.renew_job_lease.return_value = False

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)

    async def slow_send(*args: object, **kwargs: object) -> SMTPTransportResult:
        await asyncio.sleep(0.6)
        return SMTPTransportResult(
            success=True,
            response_code=250,
            error_code=None,
            error_message=None,
            message_id=f"<notification-job-{job_id}@generic-cmms.local>",
            duration_ms=600,
        )

    mock_transport.send_notification_email.side_effect = slow_send

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(job_id, claim_token)

    assert success is False
    # CRITICAL: record_attempt_outcome MUST NOT be called if lease renewal failed!
    assert mock_repo.record_attempt_outcome.call_count == 0


@pytest.mark.asyncio
async def test_smtp_auth_failure_pauses_dispatcher_and_keeps_job_pending(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify SMTP_AUTH_FAILED pauses dispatcher and leaves job PENDING (not FAILED)."""
    job_id = uuid4()
    claim_token = "c" * 32

    mock_job = MagicMock()
    mock_job.id = job_id
    mock_job.template_code = "TEST_SMOKE_PROBE"
    mock_job.locked_by = claim_token
    mock_job.payload = {}
    mock_job.max_attempts = 3

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    mock_transport.send_notification_email.return_value = SMTPTransportResult(
        success=False,
        response_code=535,
        error_code="SMTP_AUTH_FAILED",
        error_message="Authentication credentials invalid",
        message_id=None,
        duration_ms=25,
    )

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = mock_job
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.recover_expired_leases.return_value = (0, 0)

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(job_id, claim_token)

    assert success is False
    # Worker must be paused immediately
    assert worker._is_paused is True

    # Attempt recorded as TRANSIENT_FAILURE, and next_job_status is PENDING (NOT FAILED!)
    mock_repo.record_attempt_outcome.assert_awaited_once()
    outcome_args = mock_repo.record_attempt_outcome.call_args[1]
    assert outcome_args["attempt_status"] == "TRANSIENT_FAILURE"
    assert outcome_args["next_job_status"] == "PENDING"
    assert outcome_args["error_code"] == "SMTP_AUTH_FAILED"

    # Subsequent run_once() must return 0 without claiming any jobs while paused
    mock_repo.claim_due_jobs.reset_mock()
    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        dispatched_when_paused = await worker.run_once()

    assert dispatched_when_paused == 0
    assert mock_repo.claim_due_jobs.call_count == 0


@pytest.mark.asyncio
async def test_dispatch_single_job_global_server_500_pauses_and_keeps_pending(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify SMTP_SERVER_ERROR pauses dispatcher, keeps job PENDING, and does not fail job."""
    job_id = uuid4()
    claim_token = "d" * 32

    mock_job = MagicMock()
    mock_job.id = job_id
    mock_job.template_code = "TEST_SMOKE_PROBE"
    mock_job.locked_by = claim_token
    mock_job.payload = {}
    mock_job.max_attempts = 3

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    mock_transport.send_notification_email.return_value = SMTPTransportResult(
        success=False,
        response_code=500,
        error_code="SMTP_SERVER_ERROR",
        error_message="5.0.0 Internal Server Error",
        message_id=None,
        duration_ms=40,
    )

    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = mock_job
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.recover_expired_leases.return_value = (0, 0)

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        success = await worker._dispatch_single_job(job_id, claim_token)

    assert success is False
    assert worker._is_paused is True

    # Must be recorded as TRANSIENT_FAILURE and job reset to PENDING (NOT FAILED!)
    mock_repo.record_attempt_outcome.assert_awaited_once()
    outcome_args = mock_repo.record_attempt_outcome.call_args[1]
    assert outcome_args["attempt_status"] == "TRANSIENT_FAILURE"
    assert outcome_args["next_job_status"] == "PENDING"
    assert outcome_args["error_code"] == "SMTP_SERVER_ERROR"


@pytest.mark.asyncio
async def test_concurrency_queued_jobs_released_without_smtp_after_global_failure(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify that when a global failure occurs, queued not-yet-started jobs are released safely."""
    # Set max concurrency to 1 so jobs 2 and 3 queue behind job 1
    object.__setattr__(test_dispatcher_settings, "dispatcher_max_concurrency", 1)
    object.__setattr__(test_dispatcher_settings, "dispatcher_batch_size", 3)

    job1_id, job2_id, job3_id = uuid4(), uuid4(), uuid4()

    def make_mock_job(j_id: UUID) -> MagicMock:
        j = MagicMock()
        j.id = j_id
        j.template_code = "TEST_SMOKE_PROBE"
        j.payload = {}
        j.max_attempts = 3
        return j

    jobs = [make_mock_job(job1_id), make_mock_job(job2_id), make_mock_job(job3_id)]

    mock_attempt = MagicMock()
    mock_attempt.attempt_number = 1

    captured_claim_token: list[str] = []

    def mock_claim(*args: object, **kwargs: object) -> list[MagicMock]:
        token = str(kwargs.get("claim_token", ""))
        captured_claim_token.append(token)
        for j in jobs:
            j.locked_by = token
        return jobs

    mock_repo = AsyncMock()
    mock_repo.claim_due_jobs.side_effect = mock_claim
    mock_repo.recover_expired_leases.return_value = (0, 0)
    mock_repo.get_job.side_effect = lambda j_id: next(j for j in jobs if j.id == j_id)
    mock_repo.record_attempt_started.return_value = mock_attempt
    mock_repo.release_job_lease.return_value = True

    # Transport fails on job 1 with SMTP_AUTH_FAILED
    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    mock_transport.send_notification_email.return_value = SMTPTransportResult(
        success=False,
        response_code=535,
        error_code="SMTP_AUTH_FAILED",
        error_message="Authentication credentials invalid",
        message_id=None,
        duration_ms=10,
    )

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        dispatched = await worker.run_once()

    assert dispatched == 0
    assert worker._is_paused is True
    assert len(captured_claim_token) == 1
    active_token = captured_claim_token[0]

    # Crucial assertions:
    # 1. SMTP operation was invoked ONLY ONCE (for job 1). Queued jobs 2 and 3 NEVER invoked SMTP!
    assert mock_transport.send_notification_email.call_count == 1

    # 2. Attempt STARTED was recorded ONLY ONCE (for job 1).
    # Queued jobs 2 and 3 never incremented attempts!
    assert mock_repo.record_attempt_started.call_count == 1

    # 3. Queued jobs 2 and 3 had their leases released safely back to PENDING!
    assert mock_repo.release_job_lease.call_count == 2
    for call in mock_repo.release_job_lease.call_args_list:
        assert call[1]["reset_status"] == "PENDING"
        assert call[1]["error_code"] == "DISPATCHER_PAUSED_GLOBAL_FAILURE"
        assert call[1]["claim_token"] == active_token


@pytest.mark.asyncio
async def test_concurrency_in_flight_smtp_during_global_failure(
    test_dispatcher_settings: NotificationSettings,
) -> None:
    """Verify that jobs already in flight when a global failure occurs are handled accurately."""
    # Concurrency 2 so jobs 1 and 2 run simultaneously
    object.__setattr__(test_dispatcher_settings, "dispatcher_max_concurrency", 2)
    object.__setattr__(test_dispatcher_settings, "dispatcher_batch_size", 2)

    job1_id, job2_id = uuid4(), uuid4()

    def make_mock_job(j_id: UUID) -> MagicMock:
        j = MagicMock()
        j.id = j_id
        j.template_code = "TEST_SMOKE_PROBE"
        j.payload = {}
        j.max_attempts = 3
        return j

    jobs = [make_mock_job(job1_id), make_mock_job(job2_id)]

    mock_attempt1 = MagicMock()
    mock_attempt1.attempt_number = 1
    mock_attempt2 = MagicMock()
    mock_attempt2.attempt_number = 1

    def mock_claim(*args: object, **kwargs: object) -> list[MagicMock]:
        token = str(kwargs.get("claim_token", ""))
        for j in jobs:
            j.locked_by = token
        return jobs

    mock_repo = AsyncMock()
    mock_repo.claim_due_jobs.side_effect = mock_claim
    mock_repo.recover_expired_leases.return_value = (0, 0)
    mock_repo.get_job.side_effect = lambda j_id: next(j for j in jobs if j.id == j_id)
    mock_repo.record_attempt_started.side_effect = [mock_attempt1, mock_attempt2]

    # Job 1 fails immediately with SMTP_AUTH_FAILED
    # Job 2 is already in flight (takes 0.05s) and also fails with SMTP_AUTH_FAILED
    mock_transport = AsyncMock(spec=AsyncSMTPTransport)

    async def mock_send(job_id: UUID, *args: object, **kwargs: object) -> SMTPTransportResult:
        if job_id == job1_id:
            return SMTPTransportResult(
                success=False,
                response_code=535,
                error_code="SMTP_AUTH_FAILED",
                error_message="Auth failed",
                message_id=None,
                duration_ms=5,
            )
        # Job 2 is in-flight
        await asyncio.sleep(0.05)
        return SMTPTransportResult(
            success=False,
            response_code=535,
            error_code="SMTP_AUTH_FAILED",
            error_message="Auth failed",
            message_id=None,
            duration_ms=50,
        )

    mock_transport.send_notification_email.side_effect = mock_send

    mock_session = AsyncMock()
    mock_session_factory = MagicMock()
    mock_session_factory.return_value.__aenter__.return_value = mock_session
    worker = EmailDispatcherWorker(
        settings=test_dispatcher_settings,
        session_factory=mock_session_factory,
        transport=mock_transport,
    )

    with patch(
        "app.workers.email_dispatcher.NotificationRepository",
        return_value=mock_repo,
    ):
        dispatched = await worker.run_once()

    assert dispatched == 0
    assert worker._is_paused is True

    # Both jobs started and were in flight, both recorded their attempt outcomes accurately
    assert mock_repo.record_attempt_started.call_count == 2
    assert mock_repo.record_attempt_outcome.call_count == 2
    for call in mock_repo.record_attempt_outcome.call_args_list:
        assert call[1]["attempt_status"] == "TRANSIENT_FAILURE"
        assert call[1]["next_job_status"] == "PENDING"
        assert call[1]["error_code"] == "SMTP_AUTH_FAILED"
