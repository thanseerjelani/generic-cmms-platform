"""Integration tests for Stage 6D dispatch eligibility and historical job protection."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import NotificationSettings
from app.core.crypto import EncryptedTokenEnvelope
from app.events.schemas import (
    EventEnvelope,
    UserInvitedV1Payload,
    UserInvitedV2Payload,
)
from app.modules.notifications.models import NotificationJob
from app.modules.notifications.repository import NotificationRepository
from app.transport.smtp import AsyncSMTPTransport, SMTPTransportResult
from app.workers.email_dispatcher import EmailDispatcherWorker


@pytest.mark.asyncio
async def test_claim_due_jobs_strictly_filters_by_dispatch_eligible(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Verify claim_due_jobs skips jobs where dispatch_eligible=False, even if due and pending."""
    now = datetime.now(timezone.utc)
    ineligible_id = uuid4()
    eligible_id = uuid4()
    event_id = uuid4()

    async with session_factory() as session:
        repo = NotificationRepository(session)
        # 1. Ingest an inbox event and two jobs: one ineligible (historical), one eligible (v2)
        jobs_data = [
            {
                "recipient_user_id": uuid4(),
                "recipient_destination": "ineligible@plant.example.com",
                "channel": "EMAIL",
                "template_code": "USER_INVITATION",
                "payload": {"invitation_id": str(ineligible_id)},
                "dispatch_eligible": False,  # Historical / v1 job
                "status": "PENDING",
            },
            {
                "recipient_user_id": uuid4(),
                "recipient_destination": "eligible@plant.example.com",
                "channel": "EMAIL",
                "template_code": "USER_INVITATION",
                "payload": {"invitation_id": str(eligible_id)},
                "dispatch_eligible": True,  # New v2 job
                "status": "PENDING",
            },
        ]
        await repo.record_inbox_and_jobs_atomic(
            event_id=event_id,
            event_type="test.eligibility.v1",
            event_version=1,
            producer="test-suite",
            aggregate_type="test",
            aggregate_id=str(event_id),
            payload={"test": True},
            jobs_data=jobs_data,
        )

    # 2. Claim due jobs
    claim_token = uuid4().hex
    async with session_factory() as session:
        repo = NotificationRepository(session)
        claimed = await repo.claim_due_jobs(
            claim_token=claim_token,
            batch_size=10,
            now=datetime.now(timezone.utc) + timedelta(seconds=2),
            permitted_templates=("USER_INVITATION",),
        )

    # Invariant: Only the eligible job must be claimed
    assert len(claimed) == 1
    assert claimed[0].recipient_destination == "eligible@plant.example.com"
    assert claimed[0].dispatch_eligible is True
    assert claimed[0].status == "DISPATCHING"
    assert claimed[0].locked_by == claim_token

    # 3. Verify in database that the ineligible job was untouched
    async with session_factory() as session:
        stmt = select(NotificationJob).where(
            NotificationJob.recipient_destination == "ineligible@plant.example.com"
        )
        res = await session.execute(stmt)
        ineligible_job = res.scalar_one()

        assert ineligible_job.dispatch_eligible is False
        assert ineligible_job.status == "PENDING"
        assert ineligible_job.locked_by is None
        assert ineligible_job.locked_at is None
        assert ineligible_job.attempts == 0


@pytest.mark.asyncio
async def test_v1_and_v2_events_assign_expected_dispatch_eligibility(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Verify v1 events set dispatch_eligible=False, and v2 set dispatch_eligible=True."""
    from app.events.mapper import map_event_to_notification_jobs

    now = datetime.now(timezone.utc)
    v1_evt_id = uuid4()
    v2_evt_id = uuid4()
    inv_id = uuid4()
    org_id = uuid4()

    # V1 envelope
    v1_payload = UserInvitedV1Payload(
        invitation_id=inv_id,
        organization_id=org_id,
        invited_user_id=uuid4(),
        invited_by_user_id=uuid4(),
        recipient_email="v1@plant.example.com",
        expires_at=now,
    )
    v1_env = EventEnvelope(
        event_id=v1_evt_id,
        event_type="user.invited.v1",
        event_version=1,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="invitation",
        aggregate_id=str(inv_id),
        organization_id=org_id,
        payload=v1_payload,
    )
    v1_jobs = map_event_to_notification_jobs(v1_env)
    assert len(v1_jobs) == 1
    assert v1_jobs[0]["dispatch_eligible"] is False

    # V2 envelope
    v2_payload = UserInvitedV2Payload(
        invitation_id=inv_id,
        organization_id=org_id,
        organization_name="Plant Beta",
        invited_user_id=uuid4(),
        invited_by_user_id=uuid4(),
        inviter_display_name="Site Lead",
        recipient_email="v2@plant.example.com",
        roles=["TECHNICIAN"],
        expires_at=now,
        encrypted_token=EncryptedTokenEnvelope(
            version=1,
            kid="k1",
            nonce="AAAA",
            ciphertext="BBBB",
        ),
    )
    v2_env = EventEnvelope(
        event_id=v2_evt_id,
        event_type="user.invited.v2",
        event_version=2,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="invitation",
        aggregate_id=str(inv_id),
        organization_id=org_id,
        payload=v2_payload,
    )
    v2_jobs = map_event_to_notification_jobs(v2_env)
    assert len(v2_jobs) == 1
    assert v2_jobs[0]["dispatch_eligible"] is True

    # Persist both via repository and verify database columns
    async with session_factory() as session:
        repo = NotificationRepository(session)
        await repo.record_inbox_and_jobs_atomic(
            event_id=v1_evt_id,
            event_type="user.invited.v1",
            event_version=1,
            producer="main-backend",
            aggregate_type="invitation",
            aggregate_id=str(inv_id),
            payload={"inv": 1},
            jobs_data=v1_jobs,
        )
        await repo.record_inbox_and_jobs_atomic(
            event_id=v2_evt_id,
            event_type="user.invited.v2",
            event_version=2,
            producer="main-backend",
            aggregate_type="invitation",
            aggregate_id=str(inv_id),
            payload={"inv": 2},
            jobs_data=v2_jobs,
        )

    async with session_factory() as session:
        stmt = select(NotificationJob).where(
            NotificationJob.inbox_event_id.in_([v1_evt_id, v2_evt_id])
        )
        res = await session.execute(stmt)
        persisted = {job.inbox_event_id: job for job in res.scalars().all()}

        assert persisted[v1_evt_id].dispatch_eligible is False
        assert persisted[v2_evt_id].dispatch_eligible is True


@pytest.mark.asyncio
async def test_email_dispatcher_skips_ineligible_jobs_in_run_once(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Verify EmailDispatcherWorker.run_once claims and executes only eligible jobs."""
    evt_id = uuid4()

    async with session_factory() as session:
        repo = NotificationRepository(session)
        jobs_data = [
            {
                "recipient_user_id": uuid4(),
                "recipient_destination": "historical@test.example.com",
                "channel": "EMAIL",
                "template_code": "TEST_SMOKE_PROBE",
                "payload": {"smoke": True},
                "dispatch_eligible": False,
                "status": "PENDING",
            }
        ]
        await repo.record_inbox_and_jobs_atomic(
            event_id=evt_id,
            event_type="test.smoke.v1",
            event_version=1,
            producer="test-suite",
            aggregate_type="test",
            aggregate_id=str(evt_id),
            payload={"test": True},
            jobs_data=jobs_data,
        )

    settings = NotificationSettings(
        app_env="test",
        dispatcher_enabled=True,
        smtp_host="mailpit",
        smtp_port=1025,
    )
    mock_transport = AsyncMock(spec=AsyncSMTPTransport)
    mock_transport.send_notification_email.return_value = SMTPTransportResult(
        success=True,
        response_code=250,
        error_code=None,
        error_message=None,
        message_id="<mock-msg-id@generic-cmms.local>",
        duration_ms=10,
    )

    worker = EmailDispatcherWorker(
        settings=settings,
        session_factory=session_factory,
        transport=mock_transport,
    )

    dispatched = await worker.run_once()
    assert dispatched == 0
    assert mock_transport.send_notification_email.call_count == 0

    # Job is still PENDING with 0 attempts
    async with session_factory() as session:
        stmt = select(NotificationJob).where(
            NotificationJob.recipient_destination == "historical@test.example.com"
        )
        res = await session.execute(stmt)
        job = res.scalar_one()
        assert job.status == "PENDING"
        assert job.attempts == 0
        assert job.locked_by is None
