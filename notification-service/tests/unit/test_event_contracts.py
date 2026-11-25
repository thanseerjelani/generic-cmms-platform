"""Unit tests for Notification Service event envelope, schemas, and mapper."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.events.mapper import map_event_to_notification_jobs
from app.events.schemas import (
    EventEnvelope,
    OrganizationSetupCompletedV1Payload,
    UserInvitedV1Payload,
    UserWelcomeV1Payload,
    parse_raw_event_payload,
)
from app.modules.notifications.repository import compute_event_fingerprint


def test_valid_event_envelope_parsing() -> None:
    """Verify standard envelope parses valid fields correctly."""
    event_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)

    raw_data = {
        "event_id": str(event_id),
        "event_type": "user.invited.v1",
        "event_version": 1,
        "occurred_at": now.isoformat(),
        "producer": "main-backend",
        "aggregate_type": "user_invitation",
        "aggregate_id": "inv-001",
        "organization_id": str(org_id),
        "correlation_id": "corr-100",
        "payload": {
            "invitation_id": str(uuid4()),
            "invited_user_id": str(uuid4()),
            "recipient_email": "invited@example.com",
            "invited_by_user_id": str(uuid4()),
            "organization_id": str(org_id),
            "expires_at": now.isoformat(),
        },
    }

    envelope: EventEnvelope = EventEnvelope.model_validate(raw_data)
    assert envelope.event_id == event_id
    assert envelope.event_type == "user.invited.v1"
    assert envelope.event_version == 1
    assert envelope.organization_id == org_id
    assert envelope.correlation_id == "corr-100"


def test_invalid_uuid_rejected() -> None:
    """Verify non-UUID event_id is rejected by envelope validation."""
    with pytest.raises(ValidationError):
        EventEnvelope.model_validate(
            {
                "event_id": "not-a-valid-uuid",
                "event_type": "user.invited.v1",
                "occurred_at": datetime.now(timezone.utc).isoformat(),
                "producer": "main-backend",
                "aggregate_type": "user",
                "aggregate_id": "1",
                "payload": {},
            }
        )


def test_invalid_timestamp_rejected() -> None:
    """Verify malformed timestamp is rejected by envelope validation."""
    with pytest.raises(ValidationError):
        EventEnvelope.model_validate(
            {
                "event_id": str(uuid4()),
                "event_type": "user.invited.v1",
                "occurred_at": "invalid-datetime-string",
                "producer": "main-backend",
                "aggregate_type": "user",
                "aggregate_id": "1",
                "payload": {},
            }
        )


def test_missing_required_fields_rejected() -> None:
    """Verify missing required envelope fields raise ValidationError."""
    with pytest.raises(ValidationError):
        EventEnvelope.model_validate(
            {
                "event_id": str(uuid4()),
                # missing event_type, occurred_at, producer, etc.
                "payload": {},
            }
        )


def test_user_invited_v1_payload_schema_and_mapping() -> None:
    """Verify user.invited.v1 payload validation and non-secret mapping."""
    inv_id = uuid4()
    user_id = uuid4()
    inviter_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)

    raw_payload = {
        "invitation_id": str(inv_id),
        "invited_user_id": str(user_id),
        "recipient_email": "tech@example.com",
        "invited_by_user_id": str(inviter_id),
        "organization_id": str(org_id),
        "expires_at": now.isoformat(),
    }

    parsed = parse_raw_event_payload("user.invited.v1", raw_payload)
    assert isinstance(parsed, UserInvitedV1Payload)
    assert parsed.recipient_email == "tech@example.com"
    assert not hasattr(parsed, "raw_token")

    envelope = EventEnvelope(
        event_id=uuid4(),
        event_type="user.invited.v1",
        event_version=1,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="user_invitation",
        aggregate_id=str(inv_id),
        organization_id=org_id,
        payload=parsed,
    )

    jobs = map_event_to_notification_jobs(envelope)
    assert len(jobs) == 1
    job = jobs[0]
    assert job["channel"] == "EMAIL"
    assert job["template_code"] == "USER_INVITATION"
    assert job.get("dispatch_eligible") is False
    assert job["recipient_user_id"] == user_id
    assert job["recipient_destination"] == "tech@example.com"
    # Verify allowlisted keys only
    assert set(job["payload"].keys()) == {
        "invitation_id",
        "organization_id",
        "invited_by_user_id",
        "expires_at",
    }
    assert "token" not in str(job["payload"])
    assert "secret" not in str(job["payload"])


def test_organization_setup_completed_v1_payload_and_mapping() -> None:
    """Verify organization.setup_completed.v1 payload validation and mapping."""
    org_id = uuid4()
    admin_id = uuid4()
    now = datetime.now(timezone.utc)

    raw_payload = {
        "organization_id": str(org_id),
        "organization_name": "ACME Industrial Inc",
        "initial_admin_user_id": str(admin_id),
        "initial_admin_email": "admin@acme.com",
        "setup_completed_at": now.isoformat(),
    }

    parsed = parse_raw_event_payload("organization.setup_completed.v1", raw_payload)
    assert isinstance(parsed, OrganizationSetupCompletedV1Payload)
    assert parsed.organization_name == "ACME Industrial Inc"

    envelope = EventEnvelope(
        event_id=uuid4(),
        event_type="organization.setup_completed.v1",
        event_version=1,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="organization",
        aggregate_id=str(org_id),
        organization_id=org_id,
        payload=parsed,
    )

    jobs = map_event_to_notification_jobs(envelope)
    assert len(jobs) == 1
    job = jobs[0]
    assert job["channel"] == "EMAIL"
    assert job["template_code"] == "ORGANIZATION_SETUP_COMPLETED"
    assert job.get("dispatch_eligible") is False
    assert job["recipient_user_id"] == admin_id
    assert job["recipient_destination"] == "admin@acme.com"
    assert job["payload"]["organization_name"] == "ACME Industrial Inc"


def test_user_welcome_v1_payload_and_mapping() -> None:
    """Verify user.welcome.v1 payload validation and mapping."""
    user_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)

    raw_payload = {
        "user_id": str(user_id),
        "organization_id": str(org_id),
        "recipient_email": "welcome.user@example.com",
        "display_name": "Jane Doe",
        "activated_at": now.isoformat(),
    }

    parsed = parse_raw_event_payload("user.welcome.v1", raw_payload)
    assert isinstance(parsed, UserWelcomeV1Payload)
    assert parsed.display_name == "Jane Doe"

    envelope = EventEnvelope(
        event_id=uuid4(),
        event_type="user.welcome.v1",
        event_version=1,
        occurred_at=now,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id=str(user_id),
        organization_id=org_id,
        payload=parsed,
    )

    jobs = map_event_to_notification_jobs(envelope)
    assert len(jobs) == 1
    job = jobs[0]
    assert job["channel"] == "EMAIL"
    assert job["template_code"] == "USER_WELCOME"
    assert job.get("dispatch_eligible") is False
    assert job["recipient_user_id"] == user_id
    assert job["recipient_destination"] == "welcome.user@example.com"
    assert job["payload"]["display_name"] == "Jane Doe"


def test_unsupported_or_invalid_payload_rejected() -> None:
    """Verify invalid email or unsupported event type raises appropriate errors."""
    with pytest.raises(ValidationError):
        parse_raw_event_payload(
            "user.welcome.v1",
            {
                "user_id": str(uuid4()),
                "organization_id": str(uuid4()),
                "recipient_email": "not-an-email",
                "display_name": "Test",
                "activated_at": datetime.now(timezone.utc).isoformat(),
            },
        )

    with pytest.raises(ValueError):
        parse_raw_event_payload("unknown.event.type", {})


def test_full_envelope_fingerprint_stability_and_sensitivity() -> None:
    """Verify complete event fingerprint is deterministic and sensitive to envelope metadata."""
    event_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)
    payload = {"k": "v", "nested": {"num": 42}}

    fp1 = compute_event_fingerprint(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-1",
        organization_id=org_id,
        correlation_id="corr-1",
        occurred_at=now,
        payload=payload,
    )

    fp2 = compute_event_fingerprint(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-1",
        organization_id=org_id,
        correlation_id="corr-1",
        occurred_at=now,
        payload=payload,
    )

    assert fp1 == fp2, "Fingerprint must be 100% deterministic"

    # Changing any envelope metadata MUST change the fingerprint
    fp_diff_corr = compute_event_fingerprint(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="main-backend",
        aggregate_type="user",
        aggregate_id="u-1",
        organization_id=org_id,
        correlation_id="corr-DIFFERENT",
        occurred_at=now,
        payload=payload,
    )
    assert fp1 != fp_diff_corr, "Altered correlation_id must alter fingerprint"

    fp_diff_producer = compute_event_fingerprint(
        event_id=event_id,
        event_type="user.welcome.v1",
        event_version=1,
        producer="malicious-actor",
        aggregate_type="user",
        aggregate_id="u-1",
        organization_id=org_id,
        correlation_id="corr-1",
        occurred_at=now,
        payload=payload,
    )
    assert fp1 != fp_diff_producer, "Altered producer must alter fingerprint"


def test_extra_fields_forbidden_on_envelope_and_payloads() -> None:
    """Verify extra='forbid' strictly rejects unknown fields on envelope and payloads."""
    event_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)

    # 1. Extra field on EventEnvelope
    with pytest.raises(ValidationError) as exc:
        EventEnvelope.model_validate(
            {
                "event_id": str(event_id),
                "event_type": "user.invited.v1",
                "event_version": 1,
                "occurred_at": now.isoformat(),
                "producer": "main-backend",
                "aggregate_type": "user",
                "aggregate_id": "1",
                "payload": {},
                "extra_unexpected_field": "disallowed",
            }
        )
    assert "extra_unexpected_field" in str(exc.value)

    # 2. Extra field on UserInvitedV1Payload
    with pytest.raises(ValidationError) as exc:
        parse_raw_event_payload(
            "user.invited.v1",
            {
                "invitation_id": str(uuid4()),
                "invited_user_id": str(uuid4()),
                "recipient_email": "test@example.com",
                "invited_by_user_id": str(uuid4()),
                "organization_id": str(org_id),
                "expires_at": now.isoformat(),
                "raw_token": "secret-must-be-rejected",
            },
        )
    assert "raw_token" in str(exc.value)

    # 3. Extra field on OrganizationSetupCompletedV1Payload
    with pytest.raises(ValidationError) as exc:
        parse_raw_event_payload(
            "organization.setup_completed.v1",
            {
                "organization_id": str(org_id),
                "organization_name": "ACME",
                "initial_admin_user_id": str(uuid4()),
                "initial_admin_email": "admin@acme.com",
                "setup_completed_at": now.isoformat(),
                "admin_password": "secret-password",
            },
        )
    assert "admin_password" in str(exc.value)

    # 4. Extra field on UserWelcomeV1Payload
    with pytest.raises(ValidationError) as exc:
        parse_raw_event_payload(
            "user.welcome.v1",
            {
                "user_id": str(uuid4()),
                "organization_id": str(org_id),
                "recipient_email": "user@example.com",
                "display_name": "User",
                "activated_at": now.isoformat(),
                "temporary_pin": 1234,
            },
        )
    assert "temporary_pin" in str(exc.value)


def test_naive_datetime_rejected_and_aware_accepted() -> None:
    """Verify AwareDatetime enforces timezone offsets and rejects naive ISO strings."""
    event_id = uuid4()
    org_id = uuid4()

    # Naive timestamp on occurred_at must fail
    with pytest.raises(ValidationError) as exc:
        EventEnvelope.model_validate(
            {
                "event_id": str(event_id),
                "event_type": "user.invited.v1",
                "event_version": 1,
                "occurred_at": "2026-11-23T10:00:00",  # No offset/Z
                "producer": "main-backend",
                "aggregate_type": "user",
                "aggregate_id": "1",
                "payload": {},
            }
        )
    assert "Input should have valid timezone information" in str(exc.value) or "timezone" in str(
        exc.value
    )

    # Naive timestamp on payload must fail
    with pytest.raises(ValidationError) as exc:
        parse_raw_event_payload(
            "user.welcome.v1",
            {
                "user_id": str(uuid4()),
                "organization_id": str(org_id),
                "recipient_email": "user@example.com",
                "display_name": "User",
                "activated_at": "2026-11-23T10:00:00",  # Naive
            },
        )
    assert "timezone" in str(exc.value)

    # Aware timestamps with various timezone offsets must succeed
    for tz_str in [
        "2026-11-23T10:00:00Z",
        "2026-11-23T10:00:00+00:00",
        "2026-11-23T15:30:00+05:30",
        "2026-11-23T06:00:00-04:00",
    ]:
        env: EventEnvelope = EventEnvelope.model_validate(
            {
                "event_id": str(event_id),
                "event_type": "user.invited.v1",
                "event_version": 1,
                "occurred_at": tz_str,
                "producer": "main-backend",
                "aggregate_type": "user",
                "aggregate_id": "1",
                "payload": {},
            }
        )
        assert env.occurred_at.tzinfo is not None
