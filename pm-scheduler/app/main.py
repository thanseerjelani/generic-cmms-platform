"""FastAPI application factory and lifespan hooks for CMMS PM Scheduler."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException

from app.api.router import api_router
from app.core.config import get_pm_settings
from app.core.exceptions import (
    AppError,
    app_error_handler,
    http_exception_handler,
    unhandled_exception_handler,
)
from app.core.logging import configure_logging
from app.database.session import close_engine, init_engine


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Configure structured logging and manage database engine lifecycle."""
    settings = get_pm_settings()
    configure_logging(settings.log_level)
    init_engine(settings)
    try:
        yield
    finally:
        await close_engine()


def create_app() -> FastAPI:
    """Build and wire the PM Scheduler FastAPI application."""
    application = FastAPI(
        title="MaintOps PM Scheduler",
        version="0.2.0",
        lifespan=lifespan,
    )
    application.add_exception_handler(AppError, app_error_handler)  # type: ignore[arg-type]
    application.add_exception_handler(HTTPException, http_exception_handler)  # type: ignore[arg-type]
    application.add_exception_handler(Exception, unhandled_exception_handler)
    application.include_router(api_router)
    return application


app = create_app()
