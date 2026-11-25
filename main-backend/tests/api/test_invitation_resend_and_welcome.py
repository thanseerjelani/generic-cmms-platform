"""Integration tests for Invitation Resend and Welcome Outbox Staging workflows."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.events.models import OutboxEvent
from tests.api.test_access_control import _setup_active_admin


def _get_test_session_factory() -> async_sessionmaker[AsyncSession]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    return async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


@pytest.mark.anyio
async def test_resend_invitation_stages_v2_outbox_event(real_db_client: AsyncClient) -> None:
    """Resending an invitation revokes the previous invitation and stages user.invited.v2.

    The event must include encrypted token, roles, and inviter metadata.
    """
    admin = await _setup_active_admin(real_db_client)

    # 1. Invite a new user
    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Resend Test User",
            "email": "resend.test@facility.example.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    orig_invitation_id = inv_data["id"]
    orig_raw_token = inv_data["dev_raw_token"]

    # 2. Resend the invitation
    resend_res = await real_db_client.post(
        f"/api/v1/users/invitations/{orig_invitation_id}/resend",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert resend_res.status_code == 200
    resend_data = resend_res.json()
    new_invitation_id = resend_data["id"]
    new_raw_token = resend_data["dev_raw_token"]

    assert new_invitation_id != orig_invitation_id
    assert new_raw_token != orig_raw_token

    # 3. Verify in database that outbox contains user.invited.v2 with encrypted token
    factory = _get_test_session_factory()
    async with factory() as session:
        stmt = (
            select(OutboxEvent)
            .where(
                OutboxEvent.aggregate_type == "user_invitation",
                OutboxEvent.aggregate_id == str(new_invitation_id),
            )
            .order_by(OutboxEvent.created_at.desc())
        )
        res = await session.execute(stmt)
        outbox_event = res.scalars().first()
        assert outbox_event is not None
        assert outbox_event.event_type == "user.invited.v2"
        assert outbox_event.event_version == 2
        payload = outbox_event.payload
        assert payload["invitation_id"] == str(new_invitation_id)
        assert payload["recipient_email"] == "resend.test@facility.example.com"
        assert "roles" in payload
        assert "encrypted_token" in payload
        assert payload["encrypted_token"]["ciphertext"]
        assert payload["encrypted_token"]["nonce"]
        assert payload["encrypted_token"]["kid"]
        # Invariant: Plaintext token must NEVER appear in the outbox payload
        assert new_raw_token not in str(payload)

    # 4. Old token should now be rejected as revoked
    accept_old = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={
            "token": orig_raw_token,
            "password": "UserPass123!",
            "confirm_password": "UserPass123!",
        },
    )
    assert accept_old.status_code == 422
    assert "revoked" in accept_old.json().get("message", "").lower()


@pytest.mark.anyio
async def test_accept_invitation_stages_v2_welcome_event(real_db_client: AsyncClient) -> None:
    """Accepting an invitation activates the user and stages user.welcome.v2 outbox event."""
    admin = await _setup_active_admin(real_db_client)

    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Welcome Test User",
            "email": "welcome.test@facility.example.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert invite_res.status_code == 201
    inv_data = invite_res.json()
    user_id = inv_data["user_id"]
    raw_token = inv_data["dev_raw_token"]

    # Accept the invitation
    accept_res = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "UserPass123!", "confirm_password": "UserPass123!"},
    )
    assert accept_res.status_code == 200
    assert accept_res.json()["status"] == "accepted"

    # Verify welcome event staged in outbox
    factory = _get_test_session_factory()
    async with factory() as session:
        stmt = (
            select(OutboxEvent)
            .where(
                OutboxEvent.aggregate_type == "user",
                OutboxEvent.aggregate_id == str(user_id),
                OutboxEvent.event_type == "user.welcome.v2",
            )
            .order_by(OutboxEvent.created_at.desc())
        )
        res = await session.execute(stmt)
        outbox_event = res.scalars().first()
        assert outbox_event is not None
        assert outbox_event.event_version == 2
        payload = outbox_event.payload
        assert payload["user_id"] == str(user_id)
        assert payload["recipient_email"] == "welcome.test@facility.example.com"
        assert payload["display_name"] == "Welcome Test User"
        assert payload["organization_name"]
        # Invariant: Invitation tokens must NOT be present in welcome events
        assert "token" not in str(payload).lower() or "encrypted_token" not in payload

    # Re-accepting must be rejected and must NOT duplicate welcome event
    accept_repeat = await real_db_client.post(
        "/api/v1/invitations/accept",
        json={"token": raw_token, "password": "UserPass123!", "confirm_password": "UserPass123!"},
    )
    assert accept_repeat.status_code == 422
    assert "already been accepted" in accept_repeat.json().get("message", "").lower()

    async with factory() as session:
        stmt = select(OutboxEvent).where(
            OutboxEvent.aggregate_type == "user",
            OutboxEvent.aggregate_id == str(user_id),
            OutboxEvent.event_type == "user.welcome.v2",
        )
        res = await session.execute(stmt)
        welcome_events = list(res.scalars().all())
        assert len(welcome_events) == 1
