"""FastAPI application entrypoint for Notification Service."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.router import router as health_router
from app.core.config import get_notification_settings
from app.database.session import dispose_engine, get_async_engine
from app.modules.notifications.router import router as notifications_router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Manage application startup and shutdown lifecycle."""
    settings = get_notification_settings()
    get_async_engine(settings)
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    """Application factory for Notification Service."""
    app = FastAPI(
        title="MaintOps Notification Service",
        version="0.1.0",
        description="Notification Service for MaintOps CMMS",
        lifespan=lifespan,
    )
    app.include_router(health_router)
    app.include_router(notifications_router)
    return app


app = create_app()
