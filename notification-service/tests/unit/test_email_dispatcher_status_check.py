"""Unit tests for EmailDispatcherWorker invitation status check integration."""

from __future__ import annotations

from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.clients.delivery_status import DeliveryStatusResult
from app.modules.notifications.models import NotificationJob
from app.workers.email_dispatcher import EmailDispatcherWorker


@pytest.mark.anyio
async def test_dispatcher_cancels_job_when_invitation_ineligible() -> None:
    """Dispatcher cancels job when internal delivery status check returns ineligible."""
    job_id = uuid4()
    inv_id = uuid4()
    claim_token = uuid4().hex

    job = NotificationJob(
        id=job_id,
        inbox_event_id=uuid4(),
        template_code="USER_INVITATION",
        recipient_destination="recipient@facility.example.com",
        payload={"invitation_id": str(inv_id), "event_id": str(uuid4())},
        status="DISPATCHING",
        locked_by=claim_token,
        dispatch_eligible=True,
    )

    mock_client = AsyncMock()
    mock_client.verify_invitation_delivery.return_value = DeliveryStatusResult(
        is_eligible=False,
        status="PENDING",
        rejection_reason="SUPERSEDED",
        is_transient_failure=False,
    )

    mock_session = AsyncMock()
    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = job

    # Context manager for session
    class SessionCtx:
        async def __aenter__(self) -> any:
            return mock_session

        async def __aexit__(self, *args: any) -> None:
            pass

    session_factory = lambda: SessionCtx()  # noqa: E731

    dispatcher = EmailDispatcherWorker(
        delivery_status_client=mock_client,
        session_factory=session_factory,
    )

    # Patch NotificationRepository in worker
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(
            "app.workers.email_dispatcher.NotificationRepository",
            lambda session: mock_repo,
        )
        res = await dispatcher._dispatch_single_job(job_id=job_id, claim_token=claim_token)

    assert res is False
    mock_client.verify_invitation_delivery.assert_awaited_once_with(
        invitation_id=str(inv_id),
        event_id=job.payload["event_id"],
    )
    mock_repo.release_job_lease.assert_awaited_once_with(
        job_id=job_id,
        claim_token=claim_token,
        reset_status="CANCELLED",
        error_code="SUPERSEDED",
    )


@pytest.mark.anyio
async def test_dispatcher_retries_job_when_status_check_transient_failure() -> None:
    """Dispatcher releases lease to PENDING with retry delay on status check transient error."""
    job_id = uuid4()
    inv_id = uuid4()
    claim_token = uuid4().hex

    job = NotificationJob(
        id=job_id,
        inbox_event_id=uuid4(),
        template_code="USER_INVITATION",
        recipient_destination="recipient@facility.example.com",
        payload={"invitation_id": str(inv_id), "event_id": str(uuid4())},
        status="DISPATCHING",
        locked_by=claim_token,
        dispatch_eligible=True,
    )

    mock_client = AsyncMock()
    mock_client.verify_invitation_delivery.return_value = DeliveryStatusResult(
        is_eligible=False,
        status="NETWORK_ERROR",
        rejection_reason="MAIN_BACKEND_UNREACHABLE",
        is_transient_failure=True,
    )

    mock_session = AsyncMock()
    mock_repo = AsyncMock()
    mock_repo.get_job.return_value = job

    class SessionCtx:
        async def __aenter__(self) -> any:
            return mock_session

        async def __aexit__(self, *args: any) -> None:
            pass

    session_factory = lambda: SessionCtx()  # noqa: E731

    dispatcher = EmailDispatcherWorker(
        delivery_status_client=mock_client,
        session_factory=session_factory,
    )

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(
            "app.workers.email_dispatcher.NotificationRepository",
            lambda session: mock_repo,
        )
        res = await dispatcher._dispatch_single_job(job_id=job_id, claim_token=claim_token)

    assert res is False
    mock_repo.release_job_lease.assert_awaited_once_with(
        job_id=job_id,
        claim_token=claim_token,
        reset_status="PENDING",
        error_code="MAIN_BACKEND_UNREACHABLE",
        retry_delay_seconds=int(dispatcher.settings.dispatcher_retry_base_delay_seconds),
    )
