"""Top-level API router for PM Scheduler (health checks + /api/v1/pm/*)."""

from __future__ import annotations

from typing import Any

import structlog
from fastapi import APIRouter, HTTPException, status
from sqlalchemy import text

from app.database.session import DbSession
from app.modules.preventive_maintenance.router import router as pm_router

logger = structlog.get_logger(__name__)

api_router = APIRouter()


@api_router.get(
    "/health/live",
    tags=["health"],
    summary="Liveness check",
)
def health_live() -> dict[str, str]:
    """Process liveness check (no external dependency calls)."""
    return {"status": "ok", "service": "pm-scheduler"}


@api_router.get(
    "/health/ready",
    tags=["health"],
    summary="Readiness check",
    responses={503: {"description": "Database is not reachable."}},
)
async def health_ready(db: DbSession) -> dict[str, Any]:
    """Verify PostgreSQL connectivity before accepting traffic."""
    try:
        await db.execute(text("SELECT 1"))
        return {"status": "ready", "service": "pm-scheduler", "database": "ok"}
    except Exception:
        logger.warning("PM Scheduler readiness check failed: database unreachable")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is not reachable.",
        ) from None


api_router.include_router(pm_router, prefix="/api/v1/pm")
