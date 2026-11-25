"""Independent email dispatcher worker for MaintOps Notification Service.

Claims due notification jobs, enforces strict compile-time template allowlisting,
dispatches messages via AsyncSMTPTransport, manages distributed leases, records
immutable attempt history, and recovers expired or orphaned leases.

DELIVERY GUARANTEE:
Delivery is strictly AT-LEAST-ONCE. Distributed systems without two-phase commit
cannot guarantee exactly-once message delivery over SMTP.
If a worker crashes or network partitions occur after the SMTP server accepts an
email (250 OK) but before the outcome is committed to the database, the job lease
will eventually expire and be recovered, leading to redelivery upon retry.
Deterministic Message-ID (<notification-job-{job_id}@{domain}>) provides correlation
and tracing across Mail Transfer Agents (MTAs), but does NOT provide recipient
deduplication or exactly-once delivery guarantees.
"""

from __future__ import annotations

import asyncio
import logging
import random
import signal
import sys
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.clients.delivery_status import (
    DeliveryStatusResult,
    InternalDeliveryStatusClient,
)
from app.core.config import (
    PERMITTED_TEMPLATES,
    NotificationSettings,
    get_notification_settings,
)
from app.core.crypto import CryptoError, parse_encryption_key
from app.core.logging import mask_email, setup_logging
from app.database.session import dispose_engine, get_session_factory
from app.modules.notifications.models import NotificationJob
from app.modules.notifications.repository import NotificationRepository
from app.templates import (
    InvalidTemplateDataError,
    InvitationExpiredError,
    TemplateRenderingError,
    render_notification_email,
)
from app.templates.test_smoke import (
    SMOKE_TEST_DEFAULT_RECIPIENT,
    SMOKE_TEST_TEMPLATE_CODE,
    render_smoke_test_email,
)
from app.transport.smtp import AsyncSMTPTransport

logger = logging.getLogger("app.workers.email_dispatcher")


class EmailDispatcherWorker:
    """Supervised, independent email dispatcher worker process."""

    def __init__(
        self,
        settings: NotificationSettings | None = None,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
        transport: AsyncSMTPTransport | None = None,
        delivery_status_client: InternalDeliveryStatusClient | None = None,
    ) -> None:
        self.settings = settings or get_notification_settings()
        self.session_factory = session_factory or get_session_factory(self.settings)
        self.transport = transport or AsyncSMTPTransport(settings=self.settings)
        self.delivery_status_client = delivery_status_client or InternalDeliveryStatusClient(
            base_url=self.settings.main_backend_internal_url,
            api_key=self.settings.internal_service_api_key,
        )
        self.worker_id = f"dispatcher-{uuid4().hex[:12]}"
        self._shutdown_event = asyncio.Event()
        self._is_running = False
        self._active_tasks: set[asyncio.Task[Any]] = set()
        self._concurrency_semaphore = asyncio.Semaphore(self.settings.dispatcher_max_concurrency)
        self._pause_event = asyncio.Event()
        self._is_paused = False

    def _set_paused(self, reason: str) -> None:
        """Atomically set the shared pause event and flag to halt all dispatching."""
        self._is_paused = True
        self._pause_event.set()
        logger.critical("Dispatcher worker paused: %s", reason)

    async def run_once(self) -> int:
        """Execute a single polling, recovery, and dispatch cycle.

        Returns:
            Number of jobs successfully claimed and dispatched in this cycle.
        """
        if not self.settings.dispatcher_enabled:
            logger.info(
                "Dispatcher worker cycle invoked but worker is disabled "
                "(NOTIFICATION_DISPATCHER_ENABLED=false). Skipping."
            )
            return 0

        # 1. Recover expired leases
        async with self.session_factory() as session:
            repo = NotificationRepository(session)
            unstarted, started = await repo.recover_expired_leases(
                lease_duration_seconds=self.settings.dispatcher_lease_duration_seconds,
                retry_base_delay=self.settings.dispatcher_retry_base_delay_seconds,
                retry_max_delay=self.settings.dispatcher_retry_max_delay_seconds,
            )
            if unstarted > 0 or started > 0:
                logger.info(
                    "Recovered expired dispatch leases: %d unstarted, %d in-flight (unknown)",
                    unstarted,
                    started,
                )

        if self._is_paused or self._pause_event.is_set():
            logger.warning("Dispatcher is paused due to transport configuration/auth error.")
            return 0

        # 2. Check local environment safety guard
        if self.settings.app_env == "local":
            if self.settings.smtp_host != "mailpit" or self.settings.smtp_port != 1025:
                self._set_paused(
                    f"Security violation: Local dispatcher cannot use external SMTP host "
                    f"{self.settings.smtp_host}:{self.settings.smtp_port}."
                )
                return 0

        # 3. Calculate capacity and claim due jobs
        available_slots = self.settings.dispatcher_max_concurrency - len(self._active_tasks)
        if available_slots <= 0:
            logger.debug("Dispatcher concurrency limit reached; skipping claim cycle.")
            return 0

        claim_limit = min(self.settings.dispatcher_batch_size, available_slots)
        claim_token = uuid4().hex

        claimed_jobs: list[NotificationJob] = []
        async with self.session_factory() as session:
            repo = NotificationRepository(session)
            claimed_jobs = await repo.claim_due_jobs(
                claim_token=claim_token,
                batch_size=claim_limit,
                permitted_templates=self.settings.dispatcher_allowed_templates,
            )

        if not claimed_jobs:
            return 0

        logger.info(
            "Claimed %d due notification jobs (token=%s, permitted=%s)",
            len(claimed_jobs),
            claim_token,
            self.settings.dispatcher_allowed_templates,
        )

        # 4. Dispatch claimed jobs concurrently bounded by semaphore
        dispatch_coros = [self._dispatch_single_job(job.id, claim_token) for job in claimed_jobs]
        results = await asyncio.gather(*dispatch_coros, return_exceptions=True)
        dispatched_count = sum(1 for r in results if r is True)
        return dispatched_count

    async def _dispatch_single_job(self, job_id: UUID, claim_token: str) -> bool:
        """Safely process a single claimed notification job under ownership fencing."""
        async with self._concurrency_semaphore:
            # Check shared pause event: abort and release if another task triggered global pause
            if self._pause_event.is_set():
                logger.info(
                    "Job %s cancelled before start: dispatcher paused due to global failure. "
                    "Releasing lease.",
                    job_id,
                )
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.release_job_lease(
                        job_id=job_id,
                        claim_token=claim_token,
                        reset_status="PENDING",
                        error_code="DISPATCHER_PAUSED_GLOBAL_FAILURE",
                    )
                return False

            job_info: NotificationJob | None = None
            async with self.session_factory() as session:
                repo = NotificationRepository(session)
                job_info = await repo.get_job(job_id)

            if job_info is None or job_info.locked_by != claim_token:
                logger.warning(
                    "Job %s was unassigned or lease token mismatched. Aborting dispatch.",
                    job_id,
                )
                return False

            # Strict compile-time allowlist validation
            if job_info.template_code not in PERMITTED_TEMPLATES:
                logger.critical(
                    "Security violation: Job %s has forbidden template '%s'. "
                    "Permitted templates: %s. Releasing lease.",
                    job_id,
                    job_info.template_code,
                    PERMITTED_TEMPLATES,
                )
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.release_job_lease(
                        job_id=job_id,
                        claim_token=claim_token,
                        reset_status="FAILED",
                        error_code="FORBIDDEN_TEMPLATE",
                    )
                return False

            # Internal invitation status pre-flight verification for USER_INVITATION
            if job_info.template_code == "USER_INVITATION":
                invitation_id_val = job_info.payload.get("invitation_id")
                event_id_val = job_info.payload.get("event_id") or job_info.inbox_event_id
                if invitation_id_val:
                    try:
                        status_res = await self.delivery_status_client.verify_invitation_delivery(
                            invitation_id=invitation_id_val,
                            event_id=event_id_val,
                        )
                    except Exception as exc:
                        logger.error(
                            "Unexpected error verifying delivery status for job %s: %s",
                            job_id,
                            exc,
                        )
                        status_res = DeliveryStatusResult(
                            is_eligible=False,
                            status="CLIENT_ERROR",
                            rejection_reason="STATUS_CHECK_EXCEPTION",
                            is_transient_failure=True,
                        )

                    if not status_res.is_eligible:
                        if status_res.is_transient_failure:
                            logger.warning(
                                "Job %s: delivery status check transient failure (%s). "
                                "Releasing lease for retry.",
                                job_id,
                                status_res.rejection_reason,
                            )
                            async with self.session_factory() as session:
                                repo = NotificationRepository(session)
                                await repo.release_job_lease(
                                    job_id=job_id,
                                    claim_token=claim_token,
                                    reset_status="PENDING",
                                    error_code=status_res.rejection_reason
                                    or "STATUS_CHECK_UNAVAILABLE",
                                    retry_delay_seconds=int(
                                        self.settings.dispatcher_retry_base_delay_seconds
                                    ),
                                )
                            return False
                        else:
                            logger.info(
                                "Job %s cancelled: invitation %s no longer eligible (%s). "
                                "Releasing lease.",
                                job_id,
                                invitation_id_val,
                                status_res.rejection_reason,
                            )
                            async with self.session_factory() as session:
                                repo = NotificationRepository(session)
                                await repo.release_job_lease(
                                    job_id=job_id,
                                    claim_token=claim_token,
                                    reset_status="CANCELLED",
                                    error_code=status_res.rejection_reason
                                    or "INVITATION_INELIGIBLE",
                                )
                            return False

            # Render template
            if job_info.template_code == SMOKE_TEST_TEMPLATE_CODE:
                recipient = SMOKE_TEST_DEFAULT_RECIPIENT
                subject, plain_body, html_body = render_smoke_test_email(job_info.payload)
            else:
                recipient = job_info.recipient_destination
                try:
                    primary_key_bytes: bytes | None = None
                    if self.settings.invitation_handoff_key:
                        primary_key_bytes = parse_encryption_key(
                            self.settings.invitation_handoff_key
                        )

                    keyring_bytes: dict[str, bytes] = {}
                    for kid, raw_k in self.settings.invitation_handoff_keyring.items():
                        keyring_bytes[kid] = parse_encryption_key(raw_k)

                    subject, plain_body, html_body = render_notification_email(
                        template_code=job_info.template_code,
                        payload=job_info.payload,
                        public_url=self.settings.app_public_url,
                        key_bytes=primary_key_bytes,
                        expected_kid=self.settings.invitation_handoff_key_id,
                        keyring=keyring_bytes,
                        is_production=(self.settings.app_env == "production"),
                    )
                except InvitationExpiredError as exc:
                    logger.warning(
                        "Job %s cancelled: invitation expired (%s). Releasing lease.",
                        job_id,
                        exc,
                    )
                    async with self.session_factory() as session:
                        repo = NotificationRepository(session)
                        await repo.release_job_lease(
                            job_id=job_id,
                            claim_token=claim_token,
                            reset_status="CANCELLED",
                            error_code="INVITATION_EXPIRED",
                        )
                    return False
                except (InvalidTemplateDataError, TemplateRenderingError, CryptoError) as exc:
                    logger.error(
                        "Job %s rendering failed permanently: %s. Releasing lease.",
                        job_id,
                        exc,
                    )
                    async with self.session_factory() as session:
                        repo = NotificationRepository(session)
                        await repo.release_job_lease(
                            job_id=job_id,
                            claim_token=claim_token,
                            reset_status="FAILED",
                            error_code="TEMPLATE_RENDER_ERROR",
                        )
                    return False

            # Check pause event once more right before recording STARTED
            if self._pause_event.is_set():
                logger.info(
                    "Job %s cancelled before attempt: dispatcher paused due to global failure.",
                    job_id,
                )
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.release_job_lease(
                        job_id=job_id,
                        claim_token=claim_token,
                        reset_status="PENDING",
                        error_code="DISPATCHER_PAUSED_GLOBAL_FAILURE",
                    )
                return False

            # Record attempt STARTED
            async with self.session_factory() as session:
                repo = NotificationRepository(session)
                attempt_record = await repo.record_attempt_started(
                    job_id=job_id,
                    claim_token=claim_token,
                )

            if attempt_record is None:
                logger.warning(
                    "Failed to record STARTED attempt for job %s: lease was lost.",
                    job_id,
                )
                return False

            attempt_number = attempt_record.attempt_number
            logger.info(
                "Starting SMTP dispatch for job %s (attempt #%d, recipient=%s)",
                job_id,
                attempt_number,
                mask_email(recipient),
            )

            # In-flight lease renewal task to prevent expiration during long SMTP calls
            renewal_stop = asyncio.Event()
            lost_ownership = False

            async def _periodic_lease_renewal() -> None:
                nonlocal lost_ownership
                renewal_interval = max(
                    0.5,
                    self.settings.dispatcher_lease_duration_seconds / 3.0,
                )
                while not renewal_stop.is_set():
                    try:
                        await asyncio.wait_for(renewal_stop.wait(), timeout=renewal_interval)
                        break
                    except asyncio.TimeoutError:
                        pass

                    if renewal_stop.is_set():
                        break

                    try:
                        async with self.session_factory() as renewal_session:
                            renewal_repo = NotificationRepository(renewal_session)
                            renewed = await renewal_repo.renew_job_lease(
                                job_id=job_id,
                                claim_token=claim_token,
                            )
                            if not renewed:
                                logger.critical(
                                    "Job %s in-flight lease renewal failed: "
                                    "lease lost or token invalid!",
                                    job_id,
                                )
                                lost_ownership = True
                                break
                            logger.debug("Renewed in-flight lease for job %s", job_id)
                    except Exception as ren_err:
                        logger.warning(
                            "Error during in-flight lease renewal for job %s: %s",
                            job_id,
                            ren_err,
                        )

            renewal_task = asyncio.create_task(_periodic_lease_renewal())

            try:
                # Transmit via SMTP transport adapter
                transport_result = await self.transport.send_notification_email(
                    job_id=job_id,
                    to_email=recipient,
                    subject=subject,
                    plain_text=plain_body,
                    html_body=html_body,
                )
            finally:
                renewal_stop.set()
                await renewal_task

            if lost_ownership:
                logger.critical(
                    "Aborting outcome update for job %s: lease was lost during SMTP delivery.",
                    job_id,
                )
                return False

            now = datetime.now(timezone.utc)
            if transport_result.success:
                logger.info(
                    "Job %s dispatched successfully in %dms (msg_id=%s)",
                    job_id,
                    transport_result.duration_ms,
                    transport_result.message_id,
                )
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.record_attempt_outcome(
                        job_id=job_id,
                        claim_token=claim_token,
                        attempt_status="SUCCESS",
                        next_job_status="SENT",
                        response_code=transport_result.response_code,
                        error_code=None,
                        duration_ms=transport_result.duration_ms,
                        sent_at=now,
                        now=now,
                    )
                return True

            # Handle delivery failure
            err_code = transport_result.error_code or "SMTP_UNKNOWN_ERROR"

            # Global authentication, configuration, or server failure:
            # Pause dispatcher to avoid failing further jobs. Do NOT mark job permanently FAILED.
            if err_code in ("SMTP_AUTH_FAILED", "SMTP_CONFIG_ERROR", "SMTP_SERVER_ERROR"):
                self._set_paused(f"Global SMTP failure ({err_code}) on job {job_id}")
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.record_attempt_outcome(
                        job_id=job_id,
                        claim_token=claim_token,
                        attempt_status="TRANSIENT_FAILURE",
                        next_job_status="PENDING",
                        response_code=transport_result.response_code,
                        error_code=err_code,
                        duration_ms=transport_result.duration_ms,
                        now=now,
                    )
                return False

            # Recipient-specific permanent failure (e.g. 550, invalid format, header injection)
            is_permanent = err_code in (
                "INVALID_RECIPIENT_ADDRESS",
                "HEADER_INJECTION_DETECTED",
                "SMTP_PERMANENT_REJECTION",
            )

            if is_permanent:
                logger.warning(
                    "Job %s permanent failure (code=%s, resp=%s): %s",
                    job_id,
                    err_code,
                    transport_result.response_code,
                    transport_result.error_message,
                )
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.record_attempt_outcome(
                        job_id=job_id,
                        claim_token=claim_token,
                        attempt_status="PERMANENT_FAILURE",
                        next_job_status="FAILED",
                        response_code=transport_result.response_code,
                        error_code=err_code,
                        duration_ms=transport_result.duration_ms,
                        now=now,
                    )
                return False

            # Transient failure: retry with bounded exponential backoff
            can_retry = attempt_number < job_info.max_attempts
            if can_retry:
                base = self.settings.dispatcher_retry_base_delay_seconds
                cap = self.settings.dispatcher_retry_max_delay_seconds
                jitter = random.uniform(0.1, 0.5)
                delay_sec = min(base * (2 ** (attempt_number - 1)) + jitter, cap)
                next_attempt = now + timedelta(seconds=delay_sec)

                logger.warning(
                    "Job %s transient failure (code=%s). Retrying in %.1fs (attempt %d/%d)",
                    job_id,
                    err_code,
                    delay_sec,
                    attempt_number,
                    job_info.max_attempts,
                )
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.record_attempt_outcome(
                        job_id=job_id,
                        claim_token=claim_token,
                        attempt_status="TRANSIENT_FAILURE",
                        next_job_status="PENDING",
                        response_code=transport_result.response_code,
                        error_code=err_code,
                        duration_ms=transport_result.duration_ms,
                        next_attempt_at=next_attempt,
                        now=now,
                    )
            else:
                logger.error(
                    "Job %s exhausted max attempts (%d/%d). Dead lettering job.",
                    job_id,
                    attempt_number,
                    job_info.max_attempts,
                )
                async with self.session_factory() as session:
                    repo = NotificationRepository(session)
                    await repo.record_attempt_outcome(
                        job_id=job_id,
                        claim_token=claim_token,
                        attempt_status="TRANSIENT_FAILURE",
                        next_job_status="DEAD_LETTERED",
                        response_code=transport_result.response_code,
                        error_code=f"{err_code}_MAX_RETRIES",
                        duration_ms=transport_result.duration_ms,
                        now=now,
                    )
            return False

    async def start(self) -> None:
        """Start supervised polling loop until shutdown signal."""
        self._is_running = True
        logger.info(
            "Starting Email Dispatcher Worker (worker_id=%s, enabled=%s, "
            "poll_interval=%.1fs, batch_size=%d, max_concurrency=%d, smtp=%s)",
            self.worker_id,
            self.settings.dispatcher_enabled,
            self.settings.dispatcher_poll_interval_seconds,
            self.settings.dispatcher_batch_size,
            self.settings.dispatcher_max_concurrency,
            self.settings.safe_smtp_repr(),
        )

        if not self.settings.dispatcher_enabled:
            logger.info(
                "Email dispatcher is disabled by configuration "
                "(NOTIFICATION_DISPATCHER_ENABLED=false). Worker entering idle standby."
            )
            await self._shutdown_event.wait()
            self._is_running = False
            logger.info("Email Dispatcher Worker stopped.")
            return

        while not self._shutdown_event.is_set():
            try:
                dispatched = await self.run_once()
                if dispatched == 0:
                    try:
                        await asyncio.wait_for(
                            self._shutdown_event.wait(),
                            timeout=self.settings.dispatcher_poll_interval_seconds,
                        )
                    except asyncio.TimeoutError:
                        pass
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error(
                    "Unexpected error in dispatcher polling loop: %s",
                    exc,
                    exc_info=True,
                )
                try:
                    await asyncio.wait_for(
                        self._shutdown_event.wait(),
                        timeout=self.settings.dispatcher_poll_interval_seconds,
                    )
                except asyncio.TimeoutError:
                    pass

        self._is_running = False
        logger.info("Email Dispatcher Worker loop terminated.")

    async def stop(self) -> None:
        """Signal shutdown and wait for in-flight tasks to complete."""
        logger.info("Initiating graceful shutdown for Email Dispatcher Worker...")
        self._shutdown_event.set()

        if self._active_tasks:
            logger.info(
                "Waiting for %d active dispatch tasks to finish...",
                len(self._active_tasks),
            )
            _done, pending = await asyncio.wait(
                self._active_tasks,
                timeout=self.settings.consumer_shutdown_timeout_seconds,
            )
            if pending:
                logger.warning(
                    "%d dispatch tasks still pending after shutdown timeout; cancelling.",
                    len(pending),
                )
                for t in pending:
                    t.cancel()

        logger.info("Email Dispatcher Worker shutdown complete.")


async def run_dispatcher() -> None:
    """Entry point for standalone email dispatcher worker process."""
    settings = get_notification_settings()
    setup_logging(settings.log_level, settings.service_name)
    worker = EmailDispatcherWorker(settings)

    loop = asyncio.get_running_loop()
    active_sig_tasks: set[asyncio.Task[None]] = set()

    def handle_signal() -> None:
        logger.info("Received termination signal in email dispatcher.")
        task = asyncio.create_task(worker.stop())
        active_sig_tasks.add(task)
        task.add_done_callback(active_sig_tasks.discard)

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, handle_signal)
        except (NotImplementedError, AttributeError):
            pass

    try:
        await worker.start()
    finally:
        await dispose_engine()


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(run_dispatcher())
