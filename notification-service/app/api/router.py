"""HTTP router for Notification Service health and diagnostics."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dependencies import get_db_session

router = APIRouter(tags=["health"])


@router.get("/health/live", summary="Service liveness probe")
async def health_live() -> dict[str, str]:
    """Confirm the service process is up and running."""
    return {"status": "ok", "service": "notification-service"}


@router.get("/health/ready", summary="Service readiness probe")
async def health_ready(session: AsyncSession = Depends(get_db_session)) -> Any:
    """Confirm the service has active database connectivity."""
    try:
        await session.execute(text("SELECT 1;"))
        return {"status": "ready", "service": "notification-service", "database": "connected"}
    except Exception as exc:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "not_ready",
                "service": "notification-service",
                "database": "disconnected",
                "error": type(exc).__name__,
            },
        )
