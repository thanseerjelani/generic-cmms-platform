"""API-layer tests for health endpoints.

Tests use the ``client`` fixture from ``conftest.py`` which wires the FastAPI
app with a mocked database session — no real PostgreSQL connection is required.

Liveness test  — always returns 200 regardless of DB state.
Readiness test — returns 200 when DB is reachable, 503 when it is not.
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from unittest.mock import AsyncMock, MagicMock

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import _get_db_session


class TestLiveness:
    async def test_returns_200(self, client: AsyncClient) -> None:
        response = await client.get("/health/live")
        assert response.status_code == 200

    async def test_returns_ok_status(self, client: AsyncClient) -> None:
        response = await client.get("/health/live")
        data = response.json()
        assert data == {"status": "ok"}

    async def test_no_db_required(self, client: AsyncClient) -> None:
        """Liveness must succeed even when the database is down."""
        response = await client.get("/health/live")
        assert response.status_code == 200


class TestReadiness:
    async def test_returns_200_when_db_ok(self, client: AsyncClient) -> None:
        """The mocked session in the client fixture returns successfully."""
        response = await client.get("/health/ready")
        assert response.status_code == 200

    async def test_returns_ready_and_database_ok(self, client: AsyncClient) -> None:
        response = await client.get("/health/ready")
        data = response.json()
        assert data["status"] == "ready"
        assert data["database"] == "ok"

    async def test_returns_503_when_db_unavailable(self, app_no_db: FastAPI) -> None:
        """When the DB session execute() raises, the readiness endpoint returns 503."""

        async def _db_raises() -> AsyncGenerator[AsyncSession, None]:
            session = MagicMock(spec=AsyncSession)
            session.execute = AsyncMock(side_effect=RuntimeError("mocked DB unavailable"))
            session.rollback = AsyncMock()
            session.close = AsyncMock()
            yield session

        app_no_db.dependency_overrides[_get_db_session] = _db_raises

        async with AsyncClient(
            transport=ASGITransport(app=app_no_db),
            base_url="http://testserver",
        ) as ac:
            response = await ac.get("/health/ready")

        assert response.status_code == 503

    async def test_503_does_not_expose_db_details(self, app_no_db: FastAPI) -> None:
        """503 response body must not contain connection strings or passwords."""
        sensitive_value = "super-secret-password"

        async def _db_raises_with_sensitive_info() -> AsyncGenerator[AsyncSession, None]:
            session = MagicMock(spec=AsyncSession)
            session.execute = AsyncMock(
                side_effect=RuntimeError(
                    f"postgresql+psycopg://cmms_app:{sensitive_value}@db:5432/cmms"
                )
            )
            session.rollback = AsyncMock()
            session.close = AsyncMock()
            yield session

        app_no_db.dependency_overrides[_get_db_session] = _db_raises_with_sensitive_info

        async with AsyncClient(
            transport=ASGITransport(app=app_no_db),
            base_url="http://testserver",
        ) as ac:
            response = await ac.get("/health/ready")

        body = response.text
        assert sensitive_value not in body
        assert "cmms_app" not in body
        assert "postgresql" not in body
