"""CMMS Core Domain API — application entry point.

Architecture notes
------------------
- Uses an **app-factory pattern** (``create_app()``) so that tests can create
  isolated instances with dependency overrides.
- The module-level ``app`` object is required by uvicorn.
- Logging is configured inside the lifespan hook so that the log level from
  environment config is applied before the first request arrives.
- Business logic must never live here — keep route handlers thin and delegate
  to service/domain layers.
"""

from __future__ import annotations

import sys

if sys.platform == "win32":
    import asyncio
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from contextlib import asynccontextmanager
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import AsyncGenerator

import structlog
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import get_settings
from app.core.exceptions import (
    AppError,
    app_error_handler,
    http_exception_handler,
    unhandled_exception_handler,
)
from app.core.logging import configure_logging
from app.database.session import close_engine, init_engine

logger = structlog.get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan: startup actions → yield → shutdown actions.

    Startup order:
    1. Configure structured logging (must be first so subsequent logs are structured).
    2. Validate settings (pydantic-settings raises on missing required vars).
    3. Initialise the database connection pool.

    Shutdown order:
    4. Dispose the connection pool gracefully.
    """
    settings = get_settings()
    configure_logging(settings.log_level)

    logger.info(
        "Starting CMMS Core Domain API",
        env=settings.app_env,
        db_target=settings.safe_db_repr(),
    )

    init_engine(settings)
    from app.modules.assets.services.location_dependency import register_asset_location_dependency

    register_asset_location_dependency()

    yield

    logger.info("Shutting down CMMS Core Domain API")
    await close_engine()


def create_app() -> FastAPI:
    """Create and configure the FastAPI application.

    Call this once to produce the ``app`` object. In tests, call it again with
    ``app.dependency_overrides`` set on the returned instance.
    """
    settings = get_settings()
    from app.modules.assets.services.location_dependency import register_asset_location_dependency

    register_asset_location_dependency()

    app = FastAPI(
        title="CMMS Core Domain API",
        description=("Generic Industrial Maintenance Platform — Core Domain + Identity & Access"),
        version="0.1.0",
        # Disable interactive docs in production to reduce attack surface.
        docs_url="/api/docs" if settings.app_env != "production" else None,
        redoc_url="/api/redoc" if settings.app_env != "production" else None,
        openapi_url="/api/openapi.json" if settings.app_env != "production" else None,
        lifespan=lifespan,
    )

    # CORS — allow all origins only in local development.
    origins = ["*"] if settings.app_env == "local" else [settings.cmms_public_url]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    # Exception handlers — order matters; more specific types first.
    app.add_exception_handler(AppError, app_error_handler)  # type: ignore[arg-type]
    app.add_exception_handler(HTTPException, http_exception_handler)  # type: ignore[arg-type]
    app.add_exception_handler(Exception, unhandled_exception_handler)

    # Central router — includes health checks and all feature module routers.
    app.include_router(api_router)

    return app


# Module-level app instance for uvicorn: ``uvicorn app.main:app``
app = create_app()
