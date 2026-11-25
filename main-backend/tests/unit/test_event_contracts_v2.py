"""Unit tests for versioned business event contracts (v1 and v2)."""

from __future__ import annotations

import base64
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.core.crypto import EncryptedTokenEnvelope
from app.events.schemas import (
    OrganizationSetupCompletedV1Payload,
    OrganizationSetupCompletedV2Payload,
    UserInvitedV1Payload,
    UserInvitedV2Payload,
    UserWelcomeV1Payload,
    UserWelcomeV2Payload,
)


def _make_sample_envelope() -> EncryptedTokenEnvelope:
    return EncryptedTokenEnvelope(
        version=1,
        kid="k1",
        nonce=base64.b64encode(b"0" * 12).decode("ascii"),
        ciphertext=base64.b64encode(b"0" * 32).decode("ascii"),
    )


def test_v1_and_v2_user_invited_independent_validation() -> None:
    now = datetime.now(timezone.utc)
    inv_id = uuid4()
    user_id = uuid4()
    org_id = uuid4()
    actor_id = uuid4()

    # Valid v1 payload
    v1 = UserInvitedV1Payload(
        invitation_id=inv_id,
        invited_user_id=user_id,
        recipient_email="test@example.com",
        invited_by_user_id=actor_id,
        organization_id=org_id,
        expires_at=now,
    )
    assert v1.invitation_id == inv_id

    # Valid v2 payload
    v2 = UserInvitedV2Payload(
        invitation_id=inv_id,
        invited_user_id=user_id,
        recipient_email="test@example.com",
        invited_by_user_id=actor_id,
        inviter_display_name="Admin Inviter",
        organization_id=org_id,
        organization_name="Industrial Corp",
        roles=["TECHNICIAN"],
        expires_at=now,
        encrypted_token=_make_sample_envelope(),
    )
    assert v2.organization_name == "Industrial Corp"
    assert v2.inviter_display_name == "Admin Inviter"
    assert v2.roles == ["TECHNICIAN"]
    assert v2.encrypted_token.version == 1

    # v2 rejects extra fields
    with pytest.raises(ValidationError):
        UserInvitedV2Payload(
            invitation_id=inv_id,
            invited_user_id=user_id,
            recipient_email="test@example.com",
            invited_by_user_id=actor_id,
            inviter_display_name="Admin Inviter",
            organization_id=org_id,
            organization_name="Industrial Corp",
            roles=["TECHNICIAN"],
            expires_at=now,
            encrypted_token=_make_sample_envelope(),
            unexpected_field="disallowed",  # type: ignore[call-arg]
        )


def test_v1_and_v2_organization_setup_independent_validation() -> None:
    now = datetime.now(timezone.utc)
    org_id = uuid4()
    admin_id = uuid4()

    # Valid v1
    v1 = OrganizationSetupCompletedV1Payload(
        organization_id=org_id,
        organization_name="Org 1",
        initial_admin_user_id=admin_id,
        initial_admin_email="admin@example.com",
        setup_completed_at=now,
    )
    assert v1.organization_name == "Org 1"

    # Valid v2
    v2 = OrganizationSetupCompletedV2Payload(
        organization_id=org_id,
        organization_name="Org 2",
        initial_admin_user_id=admin_id,
        initial_admin_email="admin@example.com",
        initial_admin_display_name="Jane Admin",
        setup_completed_at=now,
    )
    assert v2.initial_admin_display_name == "Jane Admin"

    # v2 rejects extra fields
    with pytest.raises(ValidationError):
        OrganizationSetupCompletedV2Payload(
            organization_id=org_id,
            organization_name="Org 2",
            initial_admin_user_id=admin_id,
            initial_admin_email="admin@example.com",
            setup_completed_at=now,
            unauthorized_key="rejected",  # type: ignore[call-arg]
        )


def test_v1_and_v2_user_welcome_independent_validation() -> None:
    now = datetime.now(timezone.utc)
    user_id = uuid4()
    org_id = uuid4()

    # Valid v1
    v1 = UserWelcomeV1Payload(
        user_id=user_id,
        organization_id=org_id,
        recipient_email="user@example.com",
        display_name="John Doe",
        activated_at=now,
    )
    assert v1.display_name == "John Doe"

    # Valid v2 (requires organization_name)
    v2 = UserWelcomeV2Payload(
        user_id=user_id,
        organization_id=org_id,
        organization_name="Apex Manufacturing",
        recipient_email="user@example.com",
        display_name="John Doe",
        activated_at=now,
    )
    assert v2.organization_name == "Apex Manufacturing"

    # v2 rejects missing organization_name
    with pytest.raises(ValidationError):
        UserWelcomeV2Payload.model_validate(
            {
                "user_id": str(user_id),
                "organization_id": str(org_id),
                "recipient_email": "user@example.com",
                "display_name": "John Doe",
                "activated_at": now.isoformat(),
            }
        )
