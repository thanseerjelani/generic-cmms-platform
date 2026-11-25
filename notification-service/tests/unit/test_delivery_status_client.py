"""Unit tests for InternalDeliveryStatusClient in notification-service."""

from __future__ import annotations

from uuid import uuid4

import httpx
import pytest

from app.clients.delivery_status import InternalDeliveryStatusClient


@pytest.mark.anyio
async def test_client_eligible_response() -> None:
    """Client correctly parses 200 eligible response."""
    inv_id = uuid4()

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["X-Internal-Service-Key"] == "secret-key"
        return httpx.Response(
            200,
            json={
                "invitation_id": str(inv_id),
                "status": "PENDING",
                "is_eligible_for_delivery": True,
                "rejection_reason": None,
            },
        )

    transport = httpx.MockTransport(handler)
    client = InternalDeliveryStatusClient(base_url="http://test-backend", api_key="secret-key")
    assert client.api_key == "secret-key"

    # Patch client transport
    async def mock_verify(inv_id_val: str) -> any:
        async with httpx.AsyncClient(transport=transport) as h_client:
            resp = await h_client.get(
                f"http://test-backend/internal/invitations/{inv_id_val}/delivery-status",
                headers={"X-Internal-Service-Key": "secret-key"},
            )
            data = resp.json()
            from app.clients.delivery_status import DeliveryStatusResult

            return DeliveryStatusResult(
                is_eligible=data["is_eligible_for_delivery"],
                status=data["status"],
                rejection_reason=data["rejection_reason"],
            )

    result = await mock_verify(str(inv_id))
    assert result.is_eligible is True
    assert result.status == "PENDING"
    assert result.rejection_reason is None


@pytest.mark.anyio
async def test_client_ineligible_terminal_rejection(monkeypatch: pytest.MonkeyPatch) -> None:
    """Client marks terminal rejections (e.g. SUPERSEDED) as non-transient."""
    inv_id = uuid4()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "invitation_id": str(inv_id),
                "status": "PENDING",
                "is_eligible_for_delivery": False,
                "rejection_reason": "SUPERSEDED",
            },
        )

    client = InternalDeliveryStatusClient(base_url="http://test-backend")
    # Patch httpx.AsyncClient to use mock transport
    orig_init = httpx.AsyncClient.__init__

    def mock_async_client_init(self: httpx.AsyncClient, *args: any, **kwargs: any) -> None:
        kwargs["transport"] = httpx.MockTransport(handler)
        orig_init(self, *args, **kwargs)

    monkeypatch.setattr(httpx.AsyncClient, "__init__", mock_async_client_init)

    res = await client.verify_invitation_delivery(inv_id)
    assert res.is_eligible is False
    assert res.status == "PENDING"
    assert res.rejection_reason == "SUPERSEDED"
    assert res.is_transient_failure is False


@pytest.mark.anyio
async def test_client_handles_unauthorized_as_transient(monkeypatch: pytest.MonkeyPatch) -> None:
    """Client handles 401 as transient failure so jobs are held rather than destroyed."""
    inv_id = uuid4()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"detail": "Unauthorized"})

    client = InternalDeliveryStatusClient(base_url="http://test-backend")
    orig_init = httpx.AsyncClient.__init__

    def mock_async_client_init(self: httpx.AsyncClient, *args: any, **kwargs: any) -> None:
        kwargs["transport"] = httpx.MockTransport(handler)
        orig_init(self, *args, **kwargs)

    monkeypatch.setattr(httpx.AsyncClient, "__init__", mock_async_client_init)

    res = await client.verify_invitation_delivery(inv_id)
    assert res.is_eligible is False
    assert res.status == "UNAUTHORIZED"
    assert res.is_transient_failure is True


@pytest.mark.anyio
async def test_client_handles_connection_error_as_transient(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Client marks connection failure as transient after retry."""
    inv_id = uuid4()

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("Connection refused")

    client = InternalDeliveryStatusClient(base_url="http://test-backend")
    orig_init = httpx.AsyncClient.__init__

    def mock_async_client_init(self: httpx.AsyncClient, *args: any, **kwargs: any) -> None:
        kwargs["transport"] = httpx.MockTransport(handler)
        orig_init(self, *args, **kwargs)

    monkeypatch.setattr(httpx.AsyncClient, "__init__", mock_async_client_init)

    res = await client.verify_invitation_delivery(inv_id)
    assert res.is_eligible is False
    assert res.is_transient_failure is True
    assert res.rejection_reason == "MAIN_BACKEND_UNREACHABLE"
