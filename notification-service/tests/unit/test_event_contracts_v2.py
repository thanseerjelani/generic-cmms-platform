"""Unit tests for Notification Service v2 event contracts and domain mapping."""

from __future__ import annotations

import base64
from datetime import datetime, timezone
from uuid import uuid4

from app.core.crypto import EncryptedTokenEnvelope
from app.events.mapper import map_event_to_notification_jobs
from app.events.schemas import (
    EventEnvelope,
    OrganizationSetupCompletedV2Payload,
    UserInvitedV1Payload,
    UserInvitedV2Payload,
    UserWelcomeV2Payload,
)


def _make_sample_envelope() -> EncryptedTokenEnvelope:
    return EncryptedTokenEnvelope(
        version=1,
        kid="k1",
        nonce=base64.b64encode(b"0" * 12).decode("ascii"),
        ciphertext=base64.b64encode(b"0" * 32).decode("ascii"),
    )


def test_v2_user_invited_validation_and_mapping() -> None:
    now = datetime.now(timezone.utc)
    inv_id = uuid4()
    user_id = uuid4()
    org_id = uuid4()
    actor_id = uuid4()
    evt_id = uuid4()

    v2_payload = UserInvitedV2Payload(
        invitation_id=inv_id,
        invited_user_id=user_id,
        recipient_email="technician@plant.example.com",
        invited_by_user_id=actor_id,
        inviter_display_name="Operations Lead",
        organization_id=org_id,
        organization_name="Plant Alpha",
        roles=["TECHNICIAN", "OPERATOR"],
        expires_at=now,
        encrypted_token=_make_sample_envelope(),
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
        payload=v2_payload,
    )

    jobs = map_event_to_notification_jobs(envelope)
    assert len(jobs) == 1
    job = jobs[0]

    assert job["channel"] == "EMAIL"
    assert job["template_code"] == "USER_INVITATION"
    assert job["dispatch_eligible"] is True
    assert job["recipient_destination"] == "technician@plant.example.com"
    assert job["recipient_user_id"] == user_id

    # Verify payload contents
    payload = job["payload"]
    assert payload["event_version"] == 2
    assert payload["event_id"] == str(evt_id)
    assert payload["invitation_id"] == str(inv_id)
    assert payload["organization_name"] == "Plant Alpha"
    assert payload["inviter_display_name"] == "Operations Lead"
    assert payload["roles"] == ["TECHNICIAN", "OPERATOR"]
    assert "encrypted_token" in payload
    assert payload["encrypted_token"]["version"] == 1
    assert "raw_token" not in payload


def test_v2_organization_setup_validation_and_mapping() -> None:
    now = datetime.now(timezone.utc)
    org_id = uuid4()
    admin_id = uuid4()
    evt_id = uuid4()

    v2_payload = OrganizationSetupCompletedV2Payload(
        organization_id=org_id,
        organization_name="Apex Refining",
        initial_admin_user_id=admin_id,
        initial_admin_email="superadmin@apex.example.com",
        initial_admin_display_name="Site Administrator",
        setup_completed_at=now,
    )

    envelope = EventEnvelope(
        event_id=evt_id,
        event_type="organization.setup_completed.v2",
        event_version=2,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="organization",
        aggregate_id=str(org_id),
        organization_id=org_id,
        payload=v2_payload,
    )

    jobs = map_event_to_notification_jobs(envelope)
    assert len(jobs) == 1
    job = jobs[0]

    assert job["channel"] == "EMAIL"
    assert job["template_code"] == "ORGANIZATION_SETUP_COMPLETED"
    assert job["dispatch_eligible"] is True
    assert job["recipient_destination"] == "superadmin@apex.example.com"
    assert job["payload"]["organization_name"] == "Apex Refining"
    assert job["payload"]["initial_admin_display_name"] == "Site Administrator"
    assert job["payload"]["event_version"] == 2


def test_v2_user_welcome_validation_and_mapping() -> None:
    now = datetime.now(timezone.utc)
    user_id = uuid4()
    org_id = uuid4()
    evt_id = uuid4()

    v2_payload = UserWelcomeV2Payload(
        user_id=user_id,
        organization_id=org_id,
        organization_name="Reliability Facility",
        recipient_email="employee@facility.example.com",
        display_name="Jane Reliability",
        activated_at=now,
    )

    envelope = EventEnvelope(
        event_id=evt_id,
        event_type="user.welcome.v2",
        event_version=2,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id=str(user_id),
        organization_id=org_id,
        payload=v2_payload,
    )

    jobs = map_event_to_notification_jobs(envelope)
    assert len(jobs) == 1
    job = jobs[0]

    assert job["channel"] == "EMAIL"
    assert job["template_code"] == "USER_WELCOME"
    assert job["dispatch_eligible"] is True
    assert job["recipient_destination"] == "employee@facility.example.com"
    assert job["payload"]["organization_name"] == "Reliability Facility"
    assert job["payload"]["display_name"] == "Jane Reliability"
    assert job["payload"]["event_version"] == 2


def test_v1_backward_compatibility_preserved() -> None:
    now = datetime.now(timezone.utc)
    inv_id = uuid4()
    user_id = uuid4()
    org_id = uuid4()
    actor_id = uuid4()
    evt_id = uuid4()

    v1_payload = UserInvitedV1Payload(
        invitation_id=inv_id,
        invited_user_id=user_id,
        recipient_email="v1.user@test.example.com",
        invited_by_user_id=actor_id,
        organization_id=org_id,
        expires_at=now,
    )

    envelope = EventEnvelope(
        event_id=evt_id,
        event_type="user.invited.v1",
        event_version=1,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="user_invitation",
        aggregate_id=str(inv_id),
        organization_id=org_id,
        payload=v1_payload,
    )

    jobs = map_event_to_notification_jobs(envelope)
    assert len(jobs) == 1
    job = jobs[0]

    assert job["template_code"] == "USER_INVITATION"
    assert job["recipient_destination"] == "v1.user@test.example.com"
    assert "event_version" not in job["payload"]
    assert "encrypted_token" not in job["payload"]
    assert job["payload"]["invitation_id"] == str(inv_id)
