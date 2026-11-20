"""Unit tests for event schemas and envelope serialization."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.events.schemas import (
    EventEnvelope,
    OrganizationSetupCompletedV1Payload,
    UserInvitedV1Payload,
    UserWelcomeV1Payload,
)


def test_user_invited_v1_payload_valid() -> None:
    invitation_id = uuid4()
    invited_user_id = uuid4()
    invited_by_id = uuid4()
    org_id = uuid4()
    expires = datetime.now(timezone.utc)

    payload = UserInvitedV1Payload(
        invitation_id=invitation_id,
        invited_user_id=invited_user_id,
        recipient_email="tech@example.com",
        invited_by_user_id=invited_by_id,
        organization_id=org_id,
        expires_at=expires,
    )

    assert payload.invitation_id == invitation_id
    assert payload.recipient_email == "tech@example.com"
    # Ensure sensitive fields cannot be added
    assert not hasattr(payload, "raw_token")
    assert not hasattr(payload, "dev_raw_token")


def test_event_envelope_immutability_and_defaults() -> None:
    payload = {"test_key": "test_val"}
    envelope = EventEnvelope(
        event_type="test.event.v1",
        aggregate_type="test_entity",
        aggregate_id="123",
        payload=payload,
    )

    assert envelope.event_version == 1
    assert envelope.producer == "main-backend"
    assert envelope.event_id is not None
    assert envelope.occurred_at is not None

    with pytest.raises(ValidationError):
        # Pydantic frozen model prevents modification
        envelope.event_type = "modified"  # type: ignore[misc]


def test_organization_setup_completed_v1_payload() -> None:
    org_id = uuid4()
    admin_id = uuid4()
    now = datetime.now(timezone.utc)

    payload = OrganizationSetupCompletedV1Payload(
        organization_id=org_id,
        organization_name="Acme Industrial",
        initial_admin_user_id=admin_id,
        initial_admin_email="admin@acme.com",
        setup_completed_at=now,
    )

    assert payload.organization_id == org_id
    assert payload.organization_name == "Acme Industrial"
    assert payload.initial_admin_email == "admin@acme.com"


def test_user_welcome_v1_payload() -> None:
    user_id = uuid4()
    org_id = uuid4()
    now = datetime.now(timezone.utc)

    payload = UserWelcomeV1Payload(
        user_id=user_id,
        organization_id=org_id,
        recipient_email="admin@acme.com",
        display_name="Site Administrator",
        activated_at=now,
    )

    assert payload.user_id == user_id
    assert payload.recipient_email == "admin@acme.com"
    assert payload.display_name == "Site Administrator"
