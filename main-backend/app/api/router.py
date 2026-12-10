"""Aggregate this service's versioned API routers and shared health checks.

Health endpoints sit at the root path (no version prefix) so that container
orchestration and load balancers can reach them without knowing the API version.

Feature module routers are included under ``/api/v1`` as they are implemented.
Add them here — do not scatter ``app.include_router()`` calls across modules.
"""

from __future__ import annotations

from typing import Any

import structlog
from fastapi import APIRouter, HTTPException, status
from sqlalchemy import text

from app.database.session import DbSession
from app.modules.access_control.router import router as access_control_router
from app.modules.assets.public_router import router as public_assets_router
from app.modules.assets.router import router as assets_router
from app.modules.checklists.internal_pm_router import router as internal_pm_router
from app.modules.checklists.router import router as checklists_router
from app.modules.documents.router import router as documents_router
from app.modules.identity.router import router as identity_router
from app.modules.identity.shifts_router import router as shifts_router
from app.modules.inventory.router import router as inventory_router
from app.modules.locations.router import router as locations_router
from app.modules.teams.router import router as teams_router
from app.modules.users.internal_router import router as internal_users_router
from app.modules.users.router import router as users_router
from app.modules.vendors.router import router as vendors_router
from app.modules.work_orders.internal_router import router as internal_work_orders_router
from app.modules.work_orders.router import router as work_orders_router

logger = structlog.get_logger(__name__)

api_router = APIRouter()


# ── Health checks ──────────────────────────────────────────────────────────────


@api_router.get(
    "/health/live",
    tags=["health"],
    summary="Liveness check",
    response_description="Process is running.",
)
def health_live() -> dict[str, str]:
    """Return 200 OK when the process is alive.

    Container orchestrators (Docker, Kubernetes) use this to decide whether to
    restart the container. It must not check external dependencies.
    """
    return {"status": "ok"}


@api_router.get(
    "/health/ready",
    tags=["health"],
    summary="Readiness check",
    response_description="Service can accept traffic and database is reachable.",
    responses={503: {"description": "Database is not reachable."}},
)
async def health_ready(db: DbSession) -> dict[str, Any]:
    """Return 200 OK when the process can serve traffic and the database is reachable.

    Load balancers use this to decide whether to route traffic here. If the
    database is unavailable, returns 503 without exposing connection details.
    """
    try:
        await db.execute(text("SELECT 1"))
        return {"status": "ready", "database": "ok"}
    except Exception:
        logger.warning("Readiness check: database unreachable")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is not reachable.",
        ) from None


# ── Feature module routers ─────────────────────────────────────────────────────

api_router.include_router(identity_router, prefix="/api/v1")
api_router.include_router(access_control_router, prefix="/api/v1")
api_router.include_router(users_router, prefix="/api/v1")
api_router.include_router(teams_router, prefix="/api/v1")
api_router.include_router(shifts_router, prefix="/api/v1")
api_router.include_router(locations_router, prefix="/api/v1")
api_router.include_router(assets_router, prefix="/api/v1")
api_router.include_router(public_assets_router, prefix="/api/v1")
api_router.include_router(documents_router, prefix="/api/v1")
api_router.include_router(inventory_router, prefix="/api/v1")
api_router.include_router(vendors_router, prefix="/api/v1")
api_router.include_router(checklists_router, prefix="/api/v1")
api_router.include_router(work_orders_router, prefix="/api/v1")

# ── Internal service-to-service routers (excluded from public OpenAPI schema) ──

api_router.include_router(internal_users_router, prefix="/internal", include_in_schema=False)
api_router.include_router(internal_pm_router, prefix="/internal", include_in_schema=False)
api_router.include_router(
    internal_work_orders_router,
    prefix="/internal",
    include_in_schema=False,
)
