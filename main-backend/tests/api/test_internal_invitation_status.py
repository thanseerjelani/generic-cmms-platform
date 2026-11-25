"""Integration tests for the internal invitation delivery status verification endpoint."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.modules.identity.models import UserInvitation
from tests.api.test_access_control import _setup_active_admin

INTERNAL_KEY = "dev-internal-service-key-change-in-production"


def _get_test_session_factory() -> async_sessionmaker[AsyncSession]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    return async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)


@pytest.mark.anyio
async def test_internal_status_unauthorized_without_key(real_db_client: AsyncClient) -> None:
    """Requests without the X-Internal-Service-Key header must return HTTP 401."""
    res = await real_db_client.get(f"/internal/invitations/{uuid4()}/delivery-status")
    assert res.status_code == 401

    res_wrong = await real_db_client.get(
        f"/internal/invitations/{uuid4()}/delivery-status",
        headers={"X-Internal-Service-Key": "wrong-secret-key"},
    )
    assert res_wrong.status_code == 401


@pytest.mark.anyio
async def test_internal_status_not_found(real_db_client: AsyncClient) -> None:
    """Non-existent invitation returns NOT_FOUND and is_eligible_for_delivery=False."""
    random_id = uuid4()
    res = await real_db_client.get(
        f"/internal/invitations/{random_id}/delivery-status",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["invitation_id"] == str(random_id)
    assert data["is_eligible_for_delivery"] is False
    assert data["rejection_reason"] == "NOT_FOUND"


@pytest.mark.anyio
async def test_internal_status_eligible_pending(real_db_client: AsyncClient) -> None:
    """Pending unexpired invitation without superseding invitation returns eligible=True."""
    admin = await _setup_active_admin(real_db_client)

    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Pending User",
            "email": "pending.verify@facility.example.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    assert invite_res.status_code == 201
    invitation_id = invite_res.json()["id"]

    res = await real_db_client.get(
        f"/internal/invitations/{invitation_id}/delivery-status",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_eligible_for_delivery"] is True
    assert data["status"] == "PENDING"
    assert data["rejection_reason"] is None


@pytest.mark.anyio
async def test_internal_status_superseded_and_revoked(real_db_client: AsyncClient) -> None:
    """When an invitation is resent, the old invitation is both revoked and superseded."""
    admin = await _setup_active_admin(real_db_client)

    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Superseded User",
            "email": "superseded.verify@facility.example.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    orig_id = invite_res.json()["id"]

    # Resend -> revokes old, creates new
    resend_res = await real_db_client.post(
        f"/api/v1/users/invitations/{orig_id}/resend",
        headers={"Authorization": f"Bearer {admin['token']}"},
    )
    assert resend_res.status_code == 200
    new_id = resend_res.json()["id"]

    # Old invitation check
    old_status = await real_db_client.get(
        f"/internal/invitations/{orig_id}/delivery-status",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
    )
    assert old_status.status_code == 200
    old_data = old_status.json()
    assert old_data["is_eligible_for_delivery"] is False
    assert old_data["rejection_reason"] == "STATUS_REVOKED"

    # New invitation check
    new_status = await real_db_client.get(
        f"/internal/invitations/{new_id}/delivery-status",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
    )
    assert new_status.status_code == 200
    new_data = new_status.json()
    assert new_data["is_eligible_for_delivery"] is True


@pytest.mark.anyio
async def test_internal_status_expired(real_db_client: AsyncClient) -> None:
    """Expired invitation returns is_eligible_for_delivery=False with reason EXPIRED."""
    admin = await _setup_active_admin(real_db_client)

    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Expiring User",
            "email": "expiring.verify@facility.example.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    invitation_id = invite_res.json()["id"]

    # Mutate expires_at to the past
    factory = _get_test_session_factory()
    async with factory() as session:
        inv = await session.get(UserInvitation, invitation_id)
        assert inv is not None
        inv.expires_at = datetime.now(timezone.utc) - timedelta(hours=1)
        await session.commit()

    res = await real_db_client.get(
        f"/internal/invitations/{invitation_id}/delivery-status",
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_eligible_for_delivery"] is False
    assert data["rejection_reason"] == "EXPIRED"


@pytest.mark.anyio
async def test_internal_status_event_id_mismatch(real_db_client: AsyncClient) -> None:
    """Mismatched event_id query parameter returns is_eligible_for_delivery=False."""
    admin = await _setup_active_admin(real_db_client)

    invite_res = await real_db_client.post(
        "/api/v1/users/invitations",
        headers={"Authorization": f"Bearer {admin['token']}"},
        json={
            "full_name": "Event User",
            "email": "event.verify@facility.example.com",
            "role_codes": ["TECHNICIAN"],
        },
    )
    invitation_id = invite_res.json()["id"]

    # Query with random event_id
    res = await real_db_client.get(
        f"/internal/invitations/{invitation_id}/delivery-status",
        params={"event_id": str(uuid4())},
        headers={"X-Internal-Service-Key": INTERNAL_KEY},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["is_eligible_for_delivery"] is False
    assert data["rejection_reason"] == "EVENT_ID_MISMATCH"
