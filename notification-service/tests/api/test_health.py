"""API tests for Notification Service health endpoints."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_health_live_endpoint(client: AsyncClient) -> None:
    """Verify GET /health/live returns 200 OK without requiring database."""
    resp = await client.get("/health/live")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["service"] == "notification-service"


@pytest.mark.asyncio
async def test_health_ready_endpoint_connected(client: AsyncClient) -> None:
    """Verify GET /health/ready returns 200 OK when database is reachable."""
    resp = await client.get("/health/ready")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ready"
    assert data["database"] == "connected"


@pytest.mark.asyncio
async def test_health_ready_endpoint_disconnected(client: AsyncClient) -> None:
    """Verify GET /health/ready returns 503 Service Unavailable when database fails."""
    with patch("app.api.router.AsyncSession.execute", new_callable=AsyncMock) as mock_exec:
        mock_exec.side_effect = Exception("Database connection lost")
        resp = await client.get("/health/ready")
        assert resp.status_code == 503
        data = resp.json()
        assert data["status"] == "not_ready"
        assert data["database"] == "disconnected"
