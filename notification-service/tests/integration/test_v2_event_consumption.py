"""Integration tests proving v2 business events persist correctly into notification_jobs."""

from __future__ import annotations

import base64
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.crypto import EncryptedTokenEnvelope
from app.events.mapper import map_event_to_notification_jobs
from app.events.schemas import (
    EventEnvelope,
    UserInvitedV2Payload,
)
from app.modules.notifications.repository import NotificationRepository


@pytest.mark.anyio
async def test_v2_user_invited_event_persistence_in_repository(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    now = datetime.now(timezone.utc)
    inv_id = uuid4()
    user_id = uuid4()
    org_id = uuid4()
    actor_id = uuid4()
    evt_id = uuid4()

    encrypted_envelope = EncryptedTokenEnvelope(
        version=1,
        kid="k1",
        nonce=base64.b64encode(b"nonce12bytes").decode("ascii"),
        ciphertext=base64.b64encode(b"encrypted_ciphertext_with_auth_tag_32b!").decode("ascii"),
    )

    v2_payload = UserInvitedV2Payload(
        invitation_id=inv_id,
        invited_user_id=user_id,
        recipient_email="integration.v2@example.com",
        invited_by_user_id=actor_id,
        inviter_display_name="Plant Lead",
        organization_id=org_id,
        organization_name="Reliability Corp",
        roles=["ENGINEER"],
        expires_at=now,
        encrypted_token=encrypted_envelope,
    )

    envelope = EventEnvelope(
        event_id=evt_id,
        event_type="user.invited.v2",
        event_version=2,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="user_invitation",
        aggregate_id=str(inv_id),
        organization_id=org_id,
        correlation_id="corr-v2-test",
        payload=v2_payload,
    )

    async with session_factory() as session:
        repo = NotificationRepository(session)
        job_defs = map_event_to_notification_jobs(envelope)
        assert len(job_defs) == 1

        inbox_event, is_new = await repo.record_inbox_and_jobs_atomic(
            event_id=envelope.event_id,
            event_type=envelope.event_type,
            event_version=envelope.event_version,
            producer=envelope.producer,
            aggregate_type=envelope.aggregate_type,
            aggregate_id=envelope.aggregate_id,
            payload=envelope.payload.model_dump(mode="json"),
            organization_id=envelope.organization_id,
            correlation_id=envelope.correlation_id,
            jobs_data=job_defs,
        )
        await session.commit()

        assert is_new is True
        assert inbox_event.event_id == evt_id
        assert inbox_event.status == "PROCESSED"

        # Query jobs from DB
        jobs = await repo.get_jobs_for_event(evt_id)
        assert len(jobs) == 1
        persisted_job = jobs[0]

        assert persisted_job.template_code == "USER_INVITATION"
        assert persisted_job.recipient_destination == "integration.v2@example.com"
        assert persisted_job.status == "PENDING"
        assert persisted_job.attempts == 0
        assert persisted_job.dispatch_eligible is True

        assert persisted_job.payload["event_version"] == 2
        assert persisted_job.payload["event_id"] == str(evt_id)
        assert persisted_job.payload["invitation_id"] == str(inv_id)
        assert persisted_job.payload["organization_name"] == "Reliability Corp"
        assert persisted_job.payload["inviter_display_name"] == "Plant Lead"
        assert persisted_job.payload["roles"] == ["ENGINEER"]
        assert "encrypted_token" in persisted_job.payload
        assert persisted_job.payload["encrypted_token"]["kid"] == "k1"

        # Critical security invariant
        raw_payload_str = str(persisted_job.payload)
        assert "raw_token" not in raw_payload_str
        assert "dev_raw_token" not in raw_payload_str
